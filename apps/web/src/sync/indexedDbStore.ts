import type { CRDTElement, CRDTOp } from '@syncboard/crdt';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export interface LocalBoardMeta {
  slug: string;
  title: string;
  lastSeq: number;
  updatedAt: number;
}

interface OutboxRecord {
  slug: string;
  opId: string;
  op: CRDTOp;
  createdAt: number;
}

interface ElementRecord {
  slug: string;
  id: string;
  element: CRDTElement;
}

interface SyncBoardIDB extends DBSchema {
  boards_meta: {
    key: string;
    value: LocalBoardMeta;
  };
  crdt_elements: {
    key: [string, string];
    value: ElementRecord;
    indexes: { 'by-slug': string };
  };
  ops_outbox: {
    key: [string, string];
    value: OutboxRecord;
    indexes: { 'by-slug': string };
  };
}

export interface LocalPersistenceStore {
  loadBoard(slug: string): Promise<{
    meta: LocalBoardMeta | null;
    elements: CRDTElement[];
    outbox: CRDTOp[];
  }>;
  saveMeta(meta: LocalBoardMeta): Promise<void>;
  replaceElements(slug: string, elements: readonly CRDTElement[], meta?: LocalBoardMeta): Promise<void>;
  upsertElements(slug: string, elements: readonly CRDTElement[]): Promise<void>;
  enqueueOutbox(slug: string, ops: readonly CRDTOp[]): Promise<void>;
  ackOutbox(slug: string, opIds: readonly string[], lastSeq?: number): Promise<void>;
  getOutbox(slug: string): Promise<CRDTOp[]>;
  clearBoard(slug: string): Promise<void>;
}

const DB_NAME = 'syncboard-idb';
const DB_VERSION = 1;

class BrowserIndexedDbStore implements LocalPersistenceStore {
  private dbPromise: Promise<IDBPDatabase<SyncBoardIDB>> | null = null;

  private getDb(): Promise<IDBPDatabase<SyncBoardIDB>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<SyncBoardIDB>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('boards_meta')) {
            db.createObjectStore('boards_meta', { keyPath: 'slug' });
          }
          if (!db.objectStoreNames.contains('crdt_elements')) {
            const elStore = db.createObjectStore('crdt_elements', { keyPath: ['slug', 'id'] });
            elStore.createIndex('by-slug', 'slug');
          }
          if (!db.objectStoreNames.contains('ops_outbox')) {
            const outStore = db.createObjectStore('ops_outbox', { keyPath: ['slug', 'opId'] });
            outStore.createIndex('by-slug', 'slug');
          }
        },
      });
    }
    return this.dbPromise;
  }

  async loadBoard(slug: string) {
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const [meta, elRows, outboxRows] = await Promise.all([
      db.get('boards_meta', key),
      db.getAllFromIndex('crdt_elements', 'by-slug', key),
      db.getAllFromIndex('ops_outbox', 'by-slug', key),
    ]);
    outboxRows.sort((a, b) => a.createdAt - b.createdAt);
    return {
      meta: meta ?? null,
      elements: elRows.map((r) => r.element),
      outbox: outboxRows.map((r) => r.op),
    };
  }

  async saveMeta(meta: LocalBoardMeta): Promise<void> {
    const db = await this.getDb();
    await db.put('boards_meta', { ...meta, slug: meta.slug.toUpperCase() });
  }

  async replaceElements(
    slug: string,
    elements: readonly CRDTElement[],
    meta?: LocalBoardMeta,
  ): Promise<void> {
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const tx = db.transaction(['crdt_elements', 'boards_meta'], 'readwrite');
    const elStore = tx.objectStore('crdt_elements');
    const existingKeys = await elStore.index('by-slug').getAllKeys(key);
    for (const k of existingKeys) {
      await elStore.delete(k);
    }
    for (const element of elements) {
      await elStore.put({ slug: key, id: element.id, element });
    }
    if (meta) {
      await tx.objectStore('boards_meta').put({ ...meta, slug: key });
    }
    await tx.done;
  }

  async upsertElements(slug: string, elements: readonly CRDTElement[]): Promise<void> {
    if (elements.length === 0) return;
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const tx = db.transaction('crdt_elements', 'readwrite');
    for (const element of elements) {
      await tx.store.put({ slug: key, id: element.id, element });
    }
    await tx.done;
  }

  async enqueueOutbox(slug: string, ops: readonly CRDTOp[]): Promise<void> {
    if (ops.length === 0) return;
    const key = slug.toUpperCase();
    const now = Date.now();
    const db = await this.getDb();
    const tx = db.transaction('ops_outbox', 'readwrite');
    for (let i = 0; i < ops.length; i += 1) {
      const op = ops[i]!;
      await tx.store.put({ slug: key, opId: op.opId, op, createdAt: now + i * 0.001 });
    }
    await tx.done;
  }

  async ackOutbox(slug: string, opIds: readonly string[], lastSeq?: number): Promise<void> {
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const tx = db.transaction(['ops_outbox', 'boards_meta'], 'readwrite');
    for (const opId of opIds) {
      await tx.objectStore('ops_outbox').delete([key, opId]);
    }
    if (lastSeq !== undefined) {
      const existing = await tx.objectStore('boards_meta').get(key);
      await tx.objectStore('boards_meta').put({
        slug: key,
        title: existing?.title ?? 'Untitled board',
        lastSeq: Math.max(existing?.lastSeq ?? 0, lastSeq),
        updatedAt: Date.now(),
      });
    }
    await tx.done;
  }

  async getOutbox(slug: string): Promise<CRDTOp[]> {
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const rows = await db.getAllFromIndex('ops_outbox', 'by-slug', key);
    rows.sort((a, b) => a.createdAt - b.createdAt);
    return rows.map((r) => r.op);
  }

  async clearBoard(slug: string): Promise<void> {
    const key = slug.toUpperCase();
    const db = await this.getDb();
    const tx = db.transaction(['boards_meta', 'crdt_elements', 'ops_outbox'], 'readwrite');
    await tx.objectStore('boards_meta').delete(key);
    for (const k of await tx.objectStore('crdt_elements').index('by-slug').getAllKeys(key)) {
      await tx.objectStore('crdt_elements').delete(k);
    }
    for (const k of await tx.objectStore('ops_outbox').index('by-slug').getAllKeys(key)) {
      await tx.objectStore('ops_outbox').delete(k);
    }
    await tx.done;
  }
}

/**
 * In-memory fallback matching the exact IndexedDB schema for headless/Node tests.
 */
export class InMemoryPersistenceStore implements LocalPersistenceStore {
  private readonly meta = new Map<string, LocalBoardMeta>();
  private readonly elements = new Map<string, Map<string, CRDTElement>>();
  private readonly outbox = new Map<string, Map<string, CRDTOp>>();

  async loadBoard(slug: string) {
    const key = slug.toUpperCase();
    return {
      meta: this.meta.get(key) ?? null,
      elements: Array.from(this.elements.get(key)?.values() ?? []),
      outbox: Array.from(this.outbox.get(key)?.values() ?? []),
    };
  }

  async saveMeta(meta: LocalBoardMeta): Promise<void> {
    this.meta.set(meta.slug.toUpperCase(), { ...meta, slug: meta.slug.toUpperCase() });
  }

  async replaceElements(
    slug: string,
    elements: readonly CRDTElement[],
    meta?: LocalBoardMeta,
  ): Promise<void> {
    const key = slug.toUpperCase();
    const map = new Map<string, CRDTElement>();
    for (const el of elements) map.set(el.id, structuredClone(el));
    this.elements.set(key, map);
    if (meta) this.meta.set(key, { ...meta, slug: key });
  }

  async upsertElements(slug: string, elements: readonly CRDTElement[]): Promise<void> {
    const key = slug.toUpperCase();
    let map = this.elements.get(key);
    if (!map) {
      map = new Map();
      this.elements.set(key, map);
    }
    for (const el of elements) map.set(el.id, structuredClone(el));
  }

  async enqueueOutbox(slug: string, ops: readonly CRDTOp[]): Promise<void> {
    const key = slug.toUpperCase();
    let map = this.outbox.get(key);
    if (!map) {
      map = new Map();
      this.outbox.set(key, map);
    }
    for (const op of ops) map.set(op.opId, structuredClone(op));
  }

  async ackOutbox(slug: string, opIds: readonly string[], lastSeq?: number): Promise<void> {
    const key = slug.toUpperCase();
    const map = this.outbox.get(key);
    if (map) {
      for (const id of opIds) map.delete(id);
    }
    if (lastSeq !== undefined) {
      const existing = this.meta.get(key);
      this.meta.set(key, {
        slug: key,
        title: existing?.title ?? 'Untitled board',
        lastSeq: Math.max(existing?.lastSeq ?? 0, lastSeq),
        updatedAt: Date.now(),
      });
    }
  }

  async getOutbox(slug: string): Promise<CRDTOp[]> {
    const key = slug.toUpperCase();
    return Array.from(this.outbox.get(key)?.values() ?? []);
  }

  async clearBoard(slug: string): Promise<void> {
    const key = slug.toUpperCase();
    this.meta.delete(key);
    this.elements.delete(key);
    this.outbox.delete(key);
  }
}

let singletonStore: LocalPersistenceStore | null = null;

export function getDefaultPersistenceStore(): LocalPersistenceStore {
  if (singletonStore) return singletonStore;
  singletonStore =
    typeof indexedDB !== 'undefined'
      ? new BrowserIndexedDbStore()
      : new InMemoryPersistenceStore();
  return singletonStore;
}
