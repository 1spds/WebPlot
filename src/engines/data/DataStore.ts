export type DataChangeListener = (changedColumns: string[]) => void;

export interface ColumnBufferEntry {
  data: Float64Array;
  version: number;
}

export interface ColumnStats {
  count: number;
  min: number;
  max: number;
  mean: number;
  sd: number;
  median: number;
  q1: number;
  q3: number;
}

export class DataStore {
  private columns = new Map<string, ColumnBufferEntry>();
  private listeners = new Set<DataChangeListener>();

  /**
   * Stores a new immutable Float64Array buffer and increments its monotonic version.
   */
  public setColumn(name: string, values: Float64Array | number[]): number {
    const buffer =
      values instanceof Float64Array ? values : Float64Array.from(values);
    const prevVersion = this.columns.get(name)?.version ?? 0;
    const nextVersion = prevVersion + 1;

    this.columns.set(name, { data: buffer, version: nextVersion });
    this.notify([name]);
    return nextVersion;
  }

  public getColumn(name: string): Float64Array | undefined {
    return this.columns.get(name)?.data;
  }

  public getColumnVersion(name: string): number {
    return this.columns.get(name)?.version ?? 0;
  }

  public hasColumn(name: string): boolean {
    return this.columns.has(name);
  }

  public deleteColumn(name: string): void {
    if (this.columns.delete(name)) {
      this.notify([name]);
    }
  }

  public getColumnNames(): string[] {
    return Array.from(this.columns.keys());
  }

  public clearAll(): void {
    if (!this.columns.size) return;
    const removed = Array.from(this.columns.keys());
    this.columns.clear();
    this.notify(removed);
  }

  /**
   * Copy-on-write cell mutation: allocates a fresh Float64Array so previous
   * buffer references remain immutable for WebGL VBOs and Undo snapshots.
   */
  public setCellValue(name: string, rowIndex: number, value: number): number {
    if (rowIndex < 0) {
      throw new Error(`Invalid negative row index: ${rowIndex}`);
    }

    const existing = this.columns.get(name)?.data;
    const nextLen = Math.max(existing?.length ?? 0, rowIndex + 1);
    const nextBuffer = new Float64Array(nextLen);
    nextBuffer.fill(NaN);

    if (existing) {
      nextBuffer.set(existing);
    }
    nextBuffer[rowIndex] = value;

    return this.setColumn(name, nextBuffer);
  }

  /**
   * Computes a derived column from existing columns.
   */
  public computeDerivedColumn(
    targetCol: string,
    sourceCols: string[],
    transform: (rowValues: number[], rowIndex: number) => number
  ): number {
    const buffers = sourceCols.map((col) => {
      const entry = this.columns.get(col);
      if (!entry) {
        throw new Error(`Source column "${col}" does not exist in DataStore.`);
      }
      return entry.data;
    });

    const rowCount =
      buffers.length > 0 ? Math.min(...buffers.map((b) => b.length)) : 0;
    const output = new Float64Array(rowCount);
    const rowSlice = new Array<number>(buffers.length);

    for (let i = 0; i < rowCount; i++) {
      for (let c = 0; c < buffers.length; c++) {
        rowSlice[c] = buffers[c][i];
      }
      output[i] = transform(rowSlice, i);
    }

    return this.setColumn(targetCol, output);
  }

  /**
   * Computes descriptive statistics (ignoring NaN cells) for the Column Inspector.
   */
  public getColumnStats(colName: string): ColumnStats {
    const col = this.columns.get(colName)?.data;
    if (!col || col.length === 0) {
      return { count: 0, min: NaN, max: NaN, mean: NaN, sd: NaN, median: NaN, q1: NaN, q3: NaN };
    }

    let count = 0;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;

    for (let i = 0; i < col.length; i++) {
      const v = col[i];
      if (!Number.isFinite(v)) continue;
      count++;
      if (v < min) min = v;
      if (v > max) max = v;
      sum += v;
    }

    if (count === 0) {
      return { count: 0, min: NaN, max: NaN, mean: NaN, sd: NaN, median: NaN, q1: NaN, q3: NaN };
    }

    const mean = sum / count;
    let sqDiffSum = 0;
    for (let i = 0; i < col.length; i++) {
      const v = col[i];
      if (!Number.isFinite(v)) continue;
      const diff = v - mean;
      sqDiffSum += diff * diff;
    }

    const sd = count > 1 ? Math.sqrt(sqDiffSum / (count - 1)) : 0;
    const ordered = Array.from(col).filter(Number.isFinite).sort((a, b) => a - b);
    const quantile = (q: number): number => {
      const pos = (ordered.length - 1) * q;
      const lo = Math.floor(pos); const hi = Math.ceil(pos);
      return ordered[lo] + (ordered[hi] - ordered[lo]) * (pos - lo);
    };
    return { count, min, max, mean, sd, median: quantile(0.5), q1: quantile(0.25), q3: quantile(0.75) };
  }

  public getCorrelation(firstName: string, secondName: string): number {
    const first = this.columns.get(firstName)?.data;
    const second = this.columns.get(secondName)?.data;
    if (!first || !second) return NaN;
    let n = 0; let sx = 0; let sy = 0;
    const len = Math.min(first.length, second.length);
    for (let i = 0; i < len; i++) if (Number.isFinite(first[i]) && Number.isFinite(second[i])) { n++; sx += first[i]; sy += second[i]; }
    if (n < 2) return NaN;
    const mx = sx / n; const my = sy / n; let covariance = 0; let vx = 0; let vy = 0;
    for (let i = 0; i < len; i++) if (Number.isFinite(first[i]) && Number.isFinite(second[i])) {
      const dx = first[i] - mx; const dy = second[i] - my; covariance += dx * dy; vx += dx * dx; vy += dy * dy;
    }
    return vx === 0 || vy === 0 ? NaN : covariance / Math.sqrt(vx * vy);
  }

  /**
   * Computes padded [min, max] domain bounds for auto-scaling an axis.
   */
  public getColumnDomain(
    colName: string,
    options: { positiveOnly?: boolean; paddingRatio?: number } = {}
  ): [number, number] {
    const col = this.columns.get(colName)?.data;
    if (!col || col.length === 0) {
      return options.positiveOnly ? [0.1, 10] : [0, 1];
    }

    let min = Infinity;
    let max = -Infinity;

    for (let i = 0; i < col.length; i++) {
      const v = col[i];
      if (!Number.isFinite(v)) continue;
      if (options.positiveOnly && v <= 0) continue;
      if (v < min) min = v;
      if (v > max) max = v;
    }

    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return options.positiveOnly ? [0.1, 10] : [0, 1];
    }

    if (min === max) {
      return options.positiveOnly
        ? [min * 0.5, max * 2]
        : [min - 1, max + 1];
    }

    const pad = (max - min) * (options.paddingRatio ?? 0.05);
    const lower = options.positiveOnly ? Math.max(min * 0.8, min - pad) : min - pad;
    return [lower, max + pad];
  }

  public subscribe(listener: DataChangeListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(changedColumns: string[]): void {
    for (const listener of this.listeners) {
      listener(changedColumns);
    }
  }
}
