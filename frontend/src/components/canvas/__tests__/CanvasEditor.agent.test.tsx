import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

const upload = vi.hoisted(() => vi.fn(async () => ({ storageKey: 'image:test', width: 100, height: 100, mimeType: 'image/png', content: 'data:image/png;base64,AA==' })));
const save = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../lib/image-storage', async (importOriginal) => ({ ...await importOriginal<typeof import('../lib/image-storage')>(), uploadImage: upload }));
vi.mock('../lib/canvas-storage-gc', () => ({ cleanupUnusedCanvasStorage: vi.fn() }));
vi.mock('../lib/localforage-storage', () => ({ localForageStorage: { getItem: vi.fn(async () => null), setItem: save, removeItem: vi.fn(async () => {}) } }));

import { CanvasEditor } from '../CanvasEditor';
import { useCanvasStore } from '../stores/use-canvas-store';

describe('canvas agent attachment', () => {
  it('imports an explicit attachment once through the normal image path', async () => {
    upload.mockClear();
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) })));
    const id = useCanvasStore.getState().createProject();
    const onUpdate = vi.fn();
    const binding: AgentWorkbenchBinding = { task: { id: 'import', intent: 'canvas', prompt: '', action: 'import', imageIds: ['image'], status: 'pending' }, sessionId: 'session', images: [{ id: 'image', name: 'image.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }], onUpdate };
    const props = { projectId: id, onBack: vi.fn(), onRequireApiKey: vi.fn(), showToast: vi.fn(), importedTaskIds: new Set<string>() };
    const { rerender } = render(<CanvasEditor {...props} agentTask={binding} />);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ status: 'completed', resourceId: id }));
    await waitFor(() => expect(useCanvasStore.getState().openProject(id)?.nodes).toHaveLength(1));
    rerender(<CanvasEditor {...props} agentTask={{ ...binding }} />);
    expect(upload).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('persists a pending import to its original project after the editor closes', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    let release: (value: { ok: boolean; blob: () => Promise<Blob> }) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise((resolve) => { release = resolve; })));
    const original = useCanvasStore.getState().createProject();
    const other = useCanvasStore.getState().createProject();
    const onUpdate = vi.fn();
    const binding: AgentWorkbenchBinding = { task: { id: 'delayed', intent: 'canvas', prompt: '', action: 'import', imageIds: ['image'], status: 'pending' }, sessionId: 'session', images: [{ id: 'image', name: 'image.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }], onUpdate };
    const props = { onBack: vi.fn(), onRequireApiKey: vi.fn(), showToast: vi.fn(), importedTaskIds: new Set<string>() };
    const first = render(<CanvasEditor {...props} projectId={original} agentTask={binding} />);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ status: 'running', resourceId: original }));
    first.unmount();
    const reopened = render(<CanvasEditor {...props} projectId={original} />);
    render(<CanvasEditor {...props} projectId={other} />);
    release({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) });
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ status: 'completed', resourceId: original }));
    expect(useCanvasStore.getState().openProject(original)?.nodes).toHaveLength(1);
    expect(useCanvasStore.getState().openProject(other)?.nodes).toHaveLength(0);
    await waitFor(() => expect(reopened.container.querySelectorAll('[data-node-id]')).toHaveLength(1));
    vi.unstubAllGlobals();
  });

  it('reports a persistence failure instead of completing the import', async () => {
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, blob: async () => new Blob(['image'], { type: 'image/png' }) })));
    const id = useCanvasStore.getState().createProject();
    save.mockRejectedValue(new Error('storage failed'));
    const onUpdate = vi.fn();
    const binding: AgentWorkbenchBinding = { task: { id: 'save-failure', intent: 'canvas', prompt: '', action: 'import', imageIds: ['image'], status: 'pending' }, sessionId: 'session', images: [{ id: 'image', name: 'image.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }], onUpdate };
    render(<CanvasEditor projectId={id} onBack={vi.fn()} onRequireApiKey={vi.fn()} showToast={vi.fn()} importedTaskIds={new Set()} agentTask={binding} />);
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'failed', resourceId: id })));
    expect(onUpdate).not.toHaveBeenCalledWith({ status: 'completed', resourceId: id });
    save.mockResolvedValue(undefined);
    vi.unstubAllGlobals();
  });
});
