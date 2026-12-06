import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import type { SliceWorkspaceDraft } from '@/lib/slice-types';

const database = vi.hoisted(() => new Map<string, SliceWorkspaceDraft>());
const packages = vi.hoisted(() => ({ import: vi.fn(), export: vi.fn(async () => {}) }));
vi.mock('@/lib/slice-db', () => ({
  putBlob: vi.fn(async () => 'blob'),
  saveWorkspace: vi.fn(async (draft: SliceWorkspaceDraft) => { database.set(draft.id, draft); }),
  listWorkspaces: vi.fn(async () => Array.from(database.values())),
  getWorkspace: vi.fn(async (id: string) => database.get(id)),
  getBlob: vi.fn(async () => null), deleteBlob: vi.fn(), deleteWorkspace: vi.fn(), copyWorkspace: vi.fn(),
}));
vi.mock('../SliceEditor', () => ({ SliceEditor: () => null }));
vi.mock('../WebReplicaWorkspace', () => ({ WebReplicaWorkspace: () => null }));
vi.mock('@/components/agent/AgentAssetPickerDialog', () => ({ AgentAssetPickerDialog: () => null }));
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ locale: 'en', t: (key: string) => key }), getIntlLocale: () => 'en', t: (key: string) => key }));
vi.mock('@/lib/slice-export', () => ({ importSliceWorkspacePackage: packages.import, exportSlicePackage: packages.export, exportFullPackage: vi.fn() }));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled: boolean }) => <button onClick={onClick} disabled={disabled}>{children}</button>,
}));

import { SliceWorkspace } from '../SliceWorkspace';
import { useSliceStore } from '../stores/use-slice-store';

describe('slice agent attachment', () => {
  beforeEach(() => {
    database.clear();
    useSliceStore.setState({ hydrated: true, activeWorkspaceId: null, activeWorkspace: null, workspaces: [], past: [], future: [] });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) })));
    vi.stubGlobal('Image', class {
      naturalWidth = 100;
      naturalHeight = 100;
      onload = () => {};
      set src(_value: string) { queueMicrotask(() => this.onload()); }
    });
    URL.createObjectURL = vi.fn(() => 'blob:test');
    URL.revokeObjectURL = vi.fn();
  });

  it('creates once from the explicit attachment and restores its resource id', async () => {
    const binding: AgentWorkbenchBinding = { task: { id: 'task', intent: 'slice', prompt: '', action: 'split', imageIds: ['image'], status: 'pending' }, sessionId: 'session', images: [{ id: 'image', name: 'image.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }], onUpdate: vi.fn() };
    const props = { wideMode: true, onConfigureApiKey: vi.fn(), onEnableWideMode: vi.fn(), showToast: vi.fn() };
    const { rerender } = render(<SliceWorkspace {...props} agentTask={binding} />);
    await waitFor(() => expect(binding.onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'review', resourceId: expect.any(String) })));
    const resourceId = useSliceStore.getState().activeWorkspaceId;
    expect(database.size).toBe(1);
    rerender(<SliceWorkspace {...props} agentTask={{ ...binding }} />);
    expect(database.size).toBe(1);
    expect(useSliceStore.getState().activeWorkspaceId).toBe(resourceId);
    rerender(<SliceWorkspace {...props} />);
    act(() => useSliceStore.getState().closeWorkspace());
    rerender(<SliceWorkspace {...props} agentTask={{ ...binding, task: { ...binding.task, status: 'review', resourceId: resourceId! } }} />);
    await waitFor(() => expect(useSliceStore.getState().activeWorkspaceId).toBe(resourceId));
    expect(database.size).toBe(1);
  });

  it('does not attribute an existing ordinary workspace export to a different task', async () => {
    const id = await useSliceStore.getState().createWorkspace(new Blob(['image']), { width: 100, height: 100 });
    await useSliceStore.getState().updateActiveWorkspace((draft) => { draft.assets = [{ id: 'asset', name: 'asset', type: 'manual_slice', placement: { x: 0, y: 0, width: 10, height: 10 }, radius: 0, transparent: false, aiTransparent: false, aiCompleted: false, hidden: false, originalBlobKey: 'original', currentBlobKey: 'current' }]; });
    const binding: AgentWorkbenchBinding = { task: { id: 'other', intent: 'slice', prompt: '', action: 'split', imageIds: [], status: 'pending', target: 'another workspace' }, sessionId: 'session', images: [], onUpdate: vi.fn() };
    render(<SliceWorkspace wideMode onConfigureApiKey={vi.fn()} onEnableWideMode={vi.fn()} showToast={vi.fn()} agentTask={binding} />);
    fireEvent.click(screen.getByText('slice.exportSlicePkg'));
    await waitFor(() => expect(packages.export).toHaveBeenCalled());
    expect(binding.onUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'completed', resourceId: id }));
  });

  it('reports the imported package workspace id', async () => {
    packages.import.mockResolvedValueOnce({ sourceBlob: new Blob(['image']), screen: { width: 100, height: 100 }, note: 'imported', assets: [], replicaFiles: null });
    const binding: AgentWorkbenchBinding = { task: { id: 'package', intent: 'slice', prompt: '', action: 'import', imageIds: [], status: 'pending' }, sessionId: 'session', images: [], onUpdate: vi.fn() };
    const { container } = render(<SliceWorkspace wideMode onConfigureApiKey={vi.fn()} onEnableWideMode={vi.fn()} showToast={vi.fn()} agentTask={binding} />);
    const input = container.querySelector('input[accept^=".zip"]')!;
    fireEvent.change(input, { target: { files: [new File(['zip'], 'package.zip', { type: 'application/zip' })] } });
    await waitFor(() => expect(binding.onUpdate).toHaveBeenCalledWith({ status: 'review', resourceId: useSliceStore.getState().activeWorkspaceId }));
    expect(useSliceStore.getState().activeWorkspace?.note).toBe('imported');
  });

  it('reports export failure only for the bound workspace', async () => {
    const id = await useSliceStore.getState().createWorkspace(new Blob(['image']), { width: 100, height: 100 });
    await useSliceStore.getState().updateActiveWorkspace((draft) => { draft.assets = [{ id: 'asset', name: 'asset', type: 'manual_slice', placement: { x: 0, y: 0, width: 10, height: 10 }, radius: 0, transparent: false, aiTransparent: false, aiCompleted: false, hidden: false, originalBlobKey: 'original', currentBlobKey: 'current' }]; });
    packages.export.mockRejectedValueOnce(new Error('export failed'));
    const binding: AgentWorkbenchBinding = { task: { id: 'bound', intent: 'slice', prompt: '', action: 'split', imageIds: [], status: 'pending', resourceId: id }, sessionId: 'session', images: [], onUpdate: vi.fn() };
    render(<SliceWorkspace wideMode onConfigureApiKey={vi.fn()} onEnableWideMode={vi.fn()} showToast={vi.fn()} agentTask={binding} />);
    fireEvent.click(screen.getByText('slice.exportSlicePkg'));
    await waitFor(() => expect(binding.onUpdate).toHaveBeenCalledWith({ status: 'failed', resourceId: id, error: 'export failed' }));
  });
});
