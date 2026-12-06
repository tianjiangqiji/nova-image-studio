import { isDiscardedWorkbenchDraft, isWorkbenchDraftForScope } from '@/lib/agent-workbench-lifecycle';

const drafts = new Map<string, unknown>();
const writes = new Map<string, Promise<void>>();
let database: Promise<IDBDatabase | null> | undefined;

function openDraftDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  database ??= new Promise(resolve => {
    const request = indexedDB.open('nova-workbench-task-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; resolve(null); };
  });
  return database;
}

export async function loadWorkbenchDraft<T>(key: string): Promise<T | null> {
  if (drafts.has(key)) return drafts.get(key) as T;
  const db = await openDraftDatabase();
  if (!db) return null;
  return new Promise(resolve => {
    const request = db.transaction('drafts', 'readonly').objectStore('drafts').get(key);
    request.onsuccess = () => resolve((drafts.has(key) ? drafts.get(key) : request.result) as T ?? null);
    request.onerror = () => resolve(null);
  });
}

export function saveWorkbenchDraft<T>(key: string, value: T): Promise<void> {
  if (isDiscardedWorkbenchDraft(key)) return Promise.resolve();
  drafts.set(key, value);
  const write = (writes.get(key) ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (isDiscardedWorkbenchDraft(key)) return;
    const db = await openDraftDatabase();
    if (!db) throw new Error('Draft storage unavailable');
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put(value, key);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error('Draft save failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('Draft save aborted'));
    });
  });
  writes.set(key, write);
  const cleanup = () => { if (writes.get(key) === write) writes.delete(key); };
  void write.then(cleanup, cleanup);
  return write;
}
export async function discardWorkbenchDrafts(scope: string): Promise<void> {
  const matches = (key: string) => isWorkbenchDraftForScope(key, scope);
  await Promise.all([...writes].filter(([key]) => matches(key)).map(([, write]) => write.catch(() => {})));
  for (const key of drafts.keys()) if (matches(key)) drafts.delete(key);
  const db = await openDraftDatabase();
  if (!db) throw new Error('Draft storage unavailable');
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('drafts', 'readwrite');
    const request = transaction.objectStore('drafts').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      if (typeof cursor.key === 'string' && matches(cursor.key)) cursor.delete();
      cursor.continue();
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Draft deletion failed'));
    transaction.onabort = () => reject(transaction.error ?? new Error('Draft deletion aborted'));
  });
}
