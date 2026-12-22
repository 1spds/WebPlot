import { WorksheetColumn } from '../../core/types';

type Token =
  | { type: 'number'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'string'; value: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' }
  | { type: 'eof' };

type ExprNode =
  | { kind: 'literal'; value: number }
  | { kind: 'var'; name: string }
  | { kind: 'col'; ref: string }
  | { kind: 'unary'; op: '+' | '-'; arg: ExprNode }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: ExprNode; right: ExprNode }
  | { kind: 'call'; fn: string; args: ExprNode[] };

const MATH_FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: (x) => Math.sin(x),
  cos: (x) => Math.cos(x),
  tan: (x) => Math.tan(x),
  asin: (x) => Math.asin(x),
  acos: (x) => Math.acos(x),
  atan: (x) => Math.atan(x),
  sinh: (x) => Math.sinh(x),
  cosh: (x) => Math.cosh(x),
  tanh: (x) => Math.tanh(x),
  exp: (x) => Math.exp(x),
  ln: (x) => Math.log(x),
  log: (x) => Math.log10(x),
  log10: (x) => Math.log10(x),
  log2: (x) => Math.log2(x),
  sqrt: (x) => Math.sqrt(x),
  abs: (x) => Math.abs(x),
  floor: (x) => Math.floor(x),
  ceil: (x) => Math.ceil(x),
  round: (x) => Math.round(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let idx = 0;

  while (idx < input.length) {
    const ch = input[idx];

    if (/\s/.test(ch)) {
      idx++;
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      const match = input.slice(idx).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
      if (!match) {
        throw new Error(`Invalid numeric literal near "${input.slice(idx, idx + 8)}"`);
      }
      tokens.push({ type: 'number', value: Number(match[0]) });
      idx += match[0].length;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      idx++;
      let str = '';
      while (idx < input.length && input[idx] !== quote) {
        str += input[idx++];
      }
      if (input[idx] !== quote) {
        throw new Error('Unterminated string literal in formula.');
      }
      idx++;
      tokens.push({ type: 'string', value: str });
      continue;
    }

    if (/[a-zA-Z_]/.test(ch)) {
      const match = input.slice(idx).match(/^[a-zA-Z_][a-zA-Z0-9_]*/);
      const name = match![0];
      tokens.push({ type: 'ident', name });
      idx += name.length;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      idx++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      idx++;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      idx++;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma' });
      idx++;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in formula.`);
  }

  tokens.push({ type: 'eof' });
  return tokens;
}

class FormulaParser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private consume(): Token {
    return this.tokens[this.pos++];
  }

  public parse(): ExprNode {
    const expr = this.parseAddSub();
    if (this.peek().type !== 'eof') {
      throw new Error('Unexpected trailing tokens in formula.');
    }
    return expr;
  }

  private parseAddSub(): ExprNode {
    let left = this.parseMulDiv();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
        this.consume();
        const right = this.parseMulDiv();
        left = { kind: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseMulDiv(): ExprNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        this.consume();
        const right = this.parseUnary();
        left = { kind: 'binary', op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const tok = this.peek();
    if (tok.type === 'op' && (tok.value === '+' || tok.value === '-')) {
      this.consume();
      return { kind: 'unary', op: tok.value, arg: this.parseUnary() };
    }
    return this.parsePower();
  }

  private parsePower(): ExprNode {
    const base = this.parsePrimary();
    const tok = this.peek();
    if (tok.type === 'op' && tok.value === '^') {
      this.consume();
      // Right-associative exponentiation
      const exponent = this.parseUnary();
      return { kind: 'binary', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(): ExprNode {
    const tok = this.peek();

    if (tok.type === 'number') {
      this.consume();
      return { kind: 'literal', value: tok.value };
    }

    if (tok.type === 'lparen') {
      this.consume();
      const inner = this.parseAddSub();
      if (this.peek().type !== 'rparen') {
        throw new Error('Missing closing parenthesis ")" in formula.');
      }
      this.consume();
      return inner;
    }

    if (tok.type === 'ident') {
      this.consume();
      const lower = tok.name.toLowerCase();

      if (this.peek().type === 'lparen') {
        this.consume(); // '('

        // Special handling for OriginPro col(A) or col("Long Name") syntax
        if (lower === 'col') {
          const argTok = this.consume();
          let ref = '';
          if (argTok.type === 'ident') ref = argTok.name;
          else if (argTok.type === 'string') ref = argTok.value;
          else {
            throw new Error('col(...) expects a column short name (e.g. col(A)) or quoted long name.');
          }

          if (this.peek().type !== 'rparen') {
            throw new Error('Missing closing ")" after col(...) reference.');
          }
          this.consume();
          return { kind: 'col', ref };
        }

        const args: ExprNode[] = [];
        if (this.peek().type !== 'rparen') {
          args.push(this.parseAddSub());
          while (this.peek().type === 'comma') {
            this.consume();
            args.push(this.parseAddSub());
          }
        }

        if (this.peek().type !== 'rparen') {
          throw new Error(`Missing closing ")" for function ${tok.name}().`);
        }
        this.consume();

        if (!MATH_FUNCTIONS[lower]) {
          throw new Error(`Unknown function "${tok.name}".`);
        }
        return { kind: 'call', fn: lower, args };
      }

      return { kind: 'var', name: lower };
    }

    throw new Error('Unexpected token in formula expression.');
  }
}

function collectColumnRefs(node: ExprNode, out: Set<string>): void {
  switch (node.kind) {
    case 'col':
      out.add(node.ref);
      break;
    case 'unary':
      collectColumnRefs(node.arg, out);
      break;
    case 'binary':
      collectColumnRefs(node.left, out);
      collectColumnRefs(node.right, out);
      break;
    case 'call':
      for (const arg of node.args) collectColumnRefs(arg, out);
      break;
    case 'literal':
    case 'var':
      break;
  }
}

/**
 * Parses a formula expression and returns all referenced column names (shortName or longName).
 */
export function extractFormulaDependencies(formula: string): string[] {
  const cleaned = formula.trim().replace(/^=/, '');
  if (!cleaned) return [];
  const ast = new FormulaParser(tokenize(cleaned)).parse();
  const refs = new Set<string>();
  collectColumnRefs(ast, refs);
  return Array.from(refs);
}

/**
 * Evaluates an F(x) column expression across `rowCount` rows into a fresh Float64Array.
 */
export function evaluateColumnFormula(options: {
  formula: string;
  rowCount: number;
  columns: WorksheetColumn[];
  resolveColumnData: (colId: string) => Float64Array | undefined;
}): Float64Array {
  const { formula, rowCount, columns, resolveColumnData } = options;
  const cleaned = formula.trim().replace(/^=/, '');
  const ast = new FormulaParser(tokenize(cleaned)).parse();

  // Pre-bind column buffers referenced in the AST
  const boundBuffers = new Map<string, Float64Array>();
  const refs = new Set<string>();
  collectColumnRefs(ast, refs);

  for (const ref of refs) {
    const lowerRef = ref.toLowerCase();
    const matchedCol = columns.find(
      (c) =>
        c.shortName.toLowerCase() === lowerRef ||
        c.longName.toLowerCase() === lowerRef
    );
    if (!matchedCol) {
      throw new Error(`Referenced column "${ref}" not found in worksheet.`);
    }
    const buf = resolveColumnData(matchedCol.id);
    if (!buf) {
      throw new Error(`Data buffer missing for column "${matchedCol.shortName}".`);
    }
    boundBuffers.set(ref, buf);
  }

  const evalNode = (node: ExprNode, rowIdx: number): number => {
    switch (node.kind) {
      case 'literal':
        return node.value;
      case 'var': {
        if (node.name === 'i') return rowIdx;
        if (node.name === 'row') return rowIdx + 1;
        if (node.name === 'pi') return Math.PI;
        if (node.name === 'e') return Math.E;
        throw new Error(`Unknown variable "${node.name}" in formula.`);
      }
      case 'col': {
        const buf = boundBuffers.get(node.ref)!;
        return rowIdx < buf.length ? buf[rowIdx] : NaN;
      }
      case 'unary': {
        const v = evalNode(node.arg, rowIdx);
        return node.op === '-' ? -v : v;
      }
      case 'binary': {
        const l = evalNode(node.left, rowIdx);
        const r = evalNode(node.right, rowIdx);
        switch (node.op) {
          case '+':
            return l + r;
          case '-':
            return l - r;
          case '*':
            return l * r;
          case '/':
            return r === 0 ? NaN : l / r;
          case '^':
            return Math.pow(l, r);
        }
      }
      case 'call': {
        const fn = MATH_FUNCTIONS[node.fn];
        const evaluatedArgs = node.args.map((a) => evalNode(a, rowIdx));
        return fn(...evaluatedArgs);
      }
    }
  };

  const result = new Float64Array(rowCount);
  for (let i = 0; i < rowCount; i++) {
    result[i] = evalNode(ast, i);
  }
  return result;
}
