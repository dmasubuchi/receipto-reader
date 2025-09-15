import { openDb, tx, put, getAll, delWhere } from '../lib/idb';
import type { FinalRecord, FinalMeta, RunMeta, Intermediate } from './types';

const DB_NAME = 'receipto-db';
const DB_VER = 1;
const STORES = {
  runs: 'runs',
  inter: 'intermediates',
  final: 'final'
};

let _db: IDBDatabase | null = null;
export async function getDb(): Promise<IDBDatabase> {
  if (_db) return _db;
  _db = await openDb(DB_NAME, DB_VER, (db) => {
    if (!db.objectStoreNames.contains(STORES.runs)) {
      const s = db.createObjectStore(STORES.runs, { keyPath: 'runId' });
      s.createIndex('createdAt', 'createdAt');
      s.createIndex('engine', 'engine');
    }
    if (!db.objectStoreNames.contains(STORES.inter)) {
      const s = db.createObjectStore(STORES.inter, { keyPath: 'id' });
      s.createIndex('by_run', 'runId');
      s.createIndex('by_run_image', ['runId','imageId'], { unique: false });
      s.createIndex('by_run_stage', ['runId','stage'], { unique: false });
    }
    if (!db.objectStoreNames.contains(STORES.final)) {
      const s = db.createObjectStore(STORES.final, { keyPath: 'id' });
      s.createIndex('by_run', 'runId');
      s.createIndex('by_review', ['runId','record.needs_review']);
    }
  });
  return _db!;
}

export async function startRun(meta: RunMeta): Promise<void> {
  const db = await getDb();
  await tx(db, [STORES.runs], 'readwrite', async (t) => { await put(t, STORES.runs, meta); });
}

export async function updateRunStats(runId: string, patch: Partial<RunMeta['stats']>): Promise<void> {
  const db = await getDb();
  await tx(db, [STORES.runs], 'readwrite', async (t) => {
    const all = await getAll<RunMeta>(t, STORES.runs);
    const cur = all.find(r => r.runId === runId);
    if (!cur) return;
    cur.stats = { ...(cur.stats ?? {}), ...(patch as any) } as any;
    await put(t, STORES.runs, cur);
  });
}

export async function saveIntermediate(x: Intermediate): Promise<void> {
  const db = await getDb();
  await tx(db, [STORES.inter], 'readwrite', async (t) => { await put(t, STORES.inter, x); });
}

export async function saveFinal(runId: string, imageId: string, record: FinalRecord, meta?: FinalMeta): Promise<void> {
  const db = await getDb();
  const row = { id: `${runId}|${imageId}`, runId, imageId, record, meta };
  await tx(db, [STORES.final], 'readwrite', async (t) => { await put(t, STORES.final, row); });
}

export async function listRuns(): Promise<RunMeta[]> {
  const db = await getDb();
  return await tx(db, [STORES.runs], 'readonly', async (t) => await getAll<RunMeta>(t, STORES.runs));
}

export async function listFinalByRun(runId: string): Promise<{ id: string; runId: string; imageId: string; record: FinalRecord; meta?: FinalMeta }[]> {
  const db = await getDb();
  return await tx(db, [STORES.final], 'readonly', async (t) => await getAll(t, STORES.final, 'by_run', runId));
}

export async function listIntermediates(runId: string, imageId: string) {
  const db = await getDb();
  return await tx(db, [STORES.inter], 'readonly', async (t) => await getAll<Intermediate>(t, STORES.inter, 'by_run_image', IDBKeyRange.only([runId, imageId])));
}

export async function deleteRun(runId: string): Promise<void> {
  const db = await getDb();
  await tx(db, [STORES.runs, STORES.inter, STORES.final], 'readwrite', async (t) => {
    await delWhere(t, STORES.inter, 'by_run', runId);
    await delWhere(t, STORES.final, 'by_run', runId);
    const os = t.objectStore(STORES.runs);
    os.delete(runId);
  });
}

export function toCsv(records: FinalRecord[]): string {
  const cols = ["id","date","merchant_name","税抜き","税込","税率","合計","currency","confidence_overall","needs_review","review_reasons","source_path"] as (keyof FinalRecord)[];
  const header = cols.join(',');
  const escape = (v: any) => {
    if (v == null) return '';
    const s = Array.isArray(v) ? v.join(';') : String(v);
    if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const lines = records.map(r => cols.map(k => escape((r as any)[k])).join(','));
  return [header, ...lines].join('\n');
}

