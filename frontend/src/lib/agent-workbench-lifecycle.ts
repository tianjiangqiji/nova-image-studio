const discardedScopes = new Set<string>();
const subscriptions = new Map<string, () => void>();
const pendingWrites = new Map<string, Set<Promise<void>>>();

export function isDiscardedWorkbenchScope(scope?: string): boolean {
  return scope !== undefined && discardedScopes.has(scope);
}

export function discardWorkbenchScope(scope: string): void {
  discardedScopes.add(scope);
  subscriptions.get(scope)?.();
  subscriptions.delete(scope);
}

export function clearScopedGifSubscription(scope: string): void {
  subscriptions.get(scope)?.();
  subscriptions.delete(scope);
}

export function setScopedGifSubscription(scope: string, unsubscribe: () => void): void {
  if (isDiscardedWorkbenchScope(scope)) unsubscribe();
  else subscriptions.set(scope, unsubscribe);
}

export function isDiscardedWorkbenchDraft(key: string): boolean {
  for (const scope of discardedScopes) {
    if (isWorkbenchDraftForScope(key, scope)) return true;
  }
  return false;
}

export function isWorkbenchDraftForScope(key: string, scope: string): boolean {
  return key === `nova-gif-settings:${scope}` || key.startsWith(`plugin:${scope.slice(0, -1)},`);
}

export function trackWorkbenchWrite(scope?: string): () => void {
  if (!scope) return () => {};
  let finish!: () => void;
  const promise = new Promise<void>(resolve => { finish = resolve; });
  const pending = pendingWrites.get(scope) ?? new Set<Promise<void>>();
  pending.add(promise);
  pendingWrites.set(scope, pending);
  return () => {
    pending.delete(promise);
    if (!pending.size) pendingWrites.delete(scope);
    finish();
  };
}

export async function waitForWorkbenchWrites(scope: string): Promise<void> {
  await Promise.all(pendingWrites.get(scope) ?? []);
}
