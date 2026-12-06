import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

it('reports an aborted write and permits the next queued write', async () => {
  let attempts = 0;
  const database = {
    transaction: () => {
      const transaction = {
        error: null,
        oncomplete: () => {},
        onabort: () => {},
        onerror: () => {},
        objectStore: () => ({ put: () => queueMicrotask(() => {
          attempts += 1;
          if (attempts === 1) transaction.onabort();
          else transaction.oncomplete();
        }) }),
      };
      return transaction;
    },
  };
  vi.stubGlobal('indexedDB', { open: () => {
    const request = { result: database, onsuccess: () => {}, onerror: () => {}, onupgradeneeded: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  } });
  const { saveWorkbenchDraft, loadWorkbenchDraft } = await import('@/lib/workbench-task-draft-store');
  const first = saveWorkbenchDraft('task', { text: 'first' });
  const second = saveWorkbenchDraft('task', { text: 'second' });
  await expect(first).rejects.toThrow('Draft save aborted');
  await expect(second).resolves.toBeUndefined();
  await expect(loadWorkbenchDraft('task')).resolves.toEqual({ text: 'second' });
  expect(attempts).toBe(2);
});

it('deletes only the selected task drafts and rejects later writes to that scope', async () => {
  const records = new Map<string, unknown>();
  const database = { transaction: () => {
    const transaction = {
      error: null, oncomplete: () => {}, onerror: () => {}, onabort: () => {},
      objectStore: () => ({
        put: (value: unknown, key: string) => { records.set(key, value); queueMicrotask(() => transaction.oncomplete()); },
        openCursor: () => {
          const request: { result: { key: string; delete: () => void; continue: () => void } | null; onsuccess: () => void } = { result: null, onsuccess: () => {} };
          const keys = [...records.keys()];
          const next = () => {
            const key = keys.shift();
            request.result = key === undefined ? null : { key, delete: () => { records.delete(key); }, continue: () => queueMicrotask(next) };
            request.onsuccess();
            if (key === undefined) transaction.oncomplete();
          };
          queueMicrotask(next);
          return request;
        },
      }),
    };
    return transaction;
  } };
  vi.stubGlobal('indexedDB', { open: () => {
    const request = { result: database, onsuccess: () => {}, onerror: () => {}, onupgradeneeded: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  } });
  const { saveWorkbenchDraft, discardWorkbenchDrafts } = await import('@/lib/workbench-task-draft-store');
  const { discardWorkbenchScope } = await import('@/lib/agent-workbench-lifecycle');
  const scope = JSON.stringify(['session', 'removed']);
  const selected = `plugin:${JSON.stringify(['session', 'removed', 'plugin'])}`;
  const other = `plugin:${JSON.stringify(['session', 'other', 'plugin'])}`;
  await Promise.all([saveWorkbenchDraft(selected, 'selected'), saveWorkbenchDraft(other, 'other')]);
  discardWorkbenchScope(scope);
  await discardWorkbenchDrafts(scope);
  await saveWorkbenchDraft(selected, 'late');
  expect([...records.entries()]).toEqual([[other, 'other']]);
});
