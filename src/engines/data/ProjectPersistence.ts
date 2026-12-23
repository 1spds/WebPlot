import { ProjectSnapshot } from '../../core/types';

export interface PersistedProject { id: string; title: string; snapshot: ProjectSnapshot; updatedAt: number; }

/** Local-only IndexedDB persistence for open workspace projects. */
export class ProjectPersistence {
  private dbPromise: Promise<IDBDatabase> | null = null;
  private openDb(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB unavailable')); return; }
      const request = indexedDB.open('webplot-workspace', 1);
      request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains('projects')) request.result.createObjectStore('projects', { keyPath: 'id' }); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('Could not open project storage'));
    });
    return this.dbPromise;
  }
  async list(): Promise<PersistedProject[]> {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const request = db.transaction('projects', 'readonly').objectStore('projects').getAll();
      request.onsuccess = () => resolve(request.result as PersistedProject[]);
      request.onerror = () => reject(request.error ?? new Error('Could not read saved projects'));
    });
  }
  async save(project: PersistedProject): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction('projects', 'readwrite').objectStore('projects').put(project);
      request.onsuccess = () => resolve(); request.onerror = () => reject(request.error ?? new Error('Could not save project'));
    });
  }
  async remove(id: string): Promise<void> {
    const db = await this.openDb();
    await new Promise<void>((resolve, reject) => {
      const request = db.transaction('projects', 'readwrite').objectStore('projects').delete(id);
      request.onsuccess = () => resolve(); request.onerror = () => reject(request.error ?? new Error('Could not delete saved project'));
    });
  }
}
