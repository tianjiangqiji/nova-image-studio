import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SliceWorkspaceDraft } from '@/lib/slice-types';

const database = vi.hoisted(() => ({ drafts: new Map<string, SliceWorkspaceDraft>(), release: undefined as (() => void) | undefined }));

vi.mock('@/lib/slice-db', () => ({
  putBlob: vi.fn(async () => 'blob'),
  saveWorkspace: vi.fn(async (draft: SliceWorkspaceDraft) => { database.drafts.set(draft.id, draft); }),
  listWorkspaces: vi.fn(async () => Array.from(database.drafts.values())),
  getWorkspace: vi.fn(async (id: string) => database.drafts.get(id)),
  deleteBlob: vi.fn(),
  deleteWorkspace: vi.fn(),
  copyWorkspace: vi.fn(),
}));

import { useSliceStore } from '../use-slice-store';

describe('slice agent workspace protection', () => {
  beforeEach(() => {
    database.drafts.clear();
    useSliceStore.setState({ activeWorkspaceId: null, activeWorkspace: null, workspaces: [], past: [], future: [] });
  });

  it('keeps the current editor when an agent creates another workspace', async () => {
    const first = await useSliceStore.getState().createWorkspace(new Blob(['first']), { width: 100, height: 100 });
    const second = await useSliceStore.getState().createWorkspace(new Blob(['second']), { width: 100, height: 100 }, true);
    expect(second).not.toBe(first);
    expect(useSliceStore.getState().activeWorkspaceId).toBe(first);
    expect(useSliceStore.getState().workspaces.map((workspace) => workspace.id)).toContain(second);
    await useSliceStore.getState().openWorkspace(second, true);
    expect(useSliceStore.getState().activeWorkspaceId).toBe(first);
    useSliceStore.getState().closeWorkspace();
    await useSliceStore.getState().openWorkspace(second, true);
    expect(useSliceStore.getState().activeWorkspaceId).toBe(second);
  });
});
