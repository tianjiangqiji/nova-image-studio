import { fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

const operations = vi.hoisted(() => ({ save: vi.fn(), list: vi.fn(async () => []) }));
vi.mock('@/lib/asset-store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/asset-store')>();
  return {
    ...actual,
    addImageAsset: operations.save,
    listAssets: operations.list,
    listAssetFolders: vi.fn(() => []),
    formatAssetSize: () => '',
    getSourceKindLabel: () => '',
  };
});
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ locale: 'en', t: (key: string) => key }), t: (key: string) => key, getIntlLocale: () => 'en' }));
vi.mock('@/lib/image-actions', () => ({ dispatchImageActionToast: vi.fn(), dispatchLayoutSpecEdit: vi.fn(), runImageAction: vi.fn() }));
vi.mock('@/components/workspace/results/HistoryImagePreview', () => ({ HistoryImagePreview: () => null }));

import { AssetsWorkspace } from '../AssetsWorkspace';

const binding = (id: string): AgentWorkbenchBinding => ({ task: { id, intent: 'assets', prompt: '', action: 'save', imageIds: [], status: 'pending' }, sessionId: 'session', images: [], onUpdate: vi.fn() });

describe('asset task saves', () => {
  it('reports the saved image to the task that initiated the import', async () => {
    let finish: (value: { id: string }) => void = () => {};
    operations.save.mockReturnValueOnce(new Promise((resolve) => { finish = resolve; }));
    const first = binding('first');
    const second = binding('second');
    const { container, rerender } = render(<AssetsWorkspace agentTask={first} />);
    await waitFor(() => expect(operations.list).toHaveBeenCalled());
    const input = container.querySelector('input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(['image'], 'a.png', { type: 'image/png' })] } });
    await waitFor(() => expect(operations.save).toHaveBeenCalled());
    rerender(<AssetsWorkspace agentTask={second} />);
    finish({ id: 'saved-image' });
    await waitFor(() => expect(first.onUpdate).toHaveBeenCalledWith({ status: 'completed', resourceId: 'saved-image' }));
    expect(second.onUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ resourceId: 'saved-image' }));
  });
});
