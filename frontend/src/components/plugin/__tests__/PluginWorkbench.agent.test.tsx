import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PluginWorkbench } from '@/components/plugin/PluginWorkbench';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import { loadWorkbenchDraft } from '@/lib/workbench-task-draft-store';
import { startPluginJob } from '@/lib/plugin-upload-runner';

vi.mock('@/lib/plugin-registry-client', () => {
  const plugin = {
    id: 'test', name: 'Test', version: '1', kind: 'video', outputs: ['video'], models: [], media: {},
    credential: { source: 'client', label: 'Key', defaultBaseUrl: '' },
    uiSchema: {
      apiVersion: 1,
      modelSelector: { facets: [{ key: 'tier', label: 'Tier' }], facetOptions: { tier: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] }, variants: [{ model: 'model-a', tier: 'a' }, { model: 'model-b', tier: 'b' }] },
      fields: [{ key: 'prompt', type: 'textarea', label: 'Prompt' }, { key: 'images', type: 'media', kind: 'images', label: 'Images', maxCount: 1 }, { key: 'last', type: 'media', kind: 'images', label: 'Last', maxCount: 1 }],
    },
  };
  const snapshot = { plugins: [plugin, { ...plugin, id: 'second', name: 'Second' }], failures: [], loadedAt: '', pluginsDir: '', providersLocked: false };
  return { subscribePluginRegistry: () => () => {}, getPluginRegistrySnapshot: () => snapshot, getPluginRegistryServerSnapshot: () => snapshot,
    loadPluginRegistry: async () => snapshot, getLastUsedPluginId: () => '', setLastUsedPluginId: vi.fn(),
    subscribePluginCredentials: () => () => {}, getCredentialVersion: () => 0, getPluginCredential: () => ({ apiKey: 'test', baseUrl: 'https://example.test' }) };
});
vi.mock('@/components/plugin/SchemaToolbar', () => ({
  SchemaIcon: () => null,
  SchemaToolbar: ({ onFacetChange }: { onFacetChange: (key: string, value: string) => void }) => <button onClick={() => onFacetChange('tier', 'b')}>switch model</button>,
}));
vi.mock('@/components/plugin/SchemaMediaField', () => ({
  SchemaMediaField: ({ items, field }: { items: { file: File }[]; field: { key: string } }) => <div data-testid={`media-${field.key}`}>{items.map(item => item.file.name).join(',')}</div>,
}));
vi.mock('@/lib/image-compress', () => ({ compressImageToWebp: async (file: File) => ({ file }) }));
vi.mock('@/lib/plugin-upload-runner', () => ({ startPluginJob: vi.fn() }));
vi.mock('@/components/workspace/dialogs/GenerationConfirmDialog', () => ({ GenerationConfirmDialog: ({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) => <div role="dialog"><button onClick={onConfirm}>confirm generation</button><button onClick={onCancel}>cancel generation</button></div> }));

function binding(id: string): AgentWorkbenchBinding {
  return { sessionId: 'session', onUpdate: vi.fn(), images: [{ id: 'image', name: 'source.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }],
    task: { id, intent: 'video', prompt: `prompt ${id}`, imageIds: ['image'], status: 'pending', parameters: { model: 'model-a' } } };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['image'], { type: 'image/png' }) })));
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
});

it('switches providers and starts only after confirmation', async () => {
  render(<PluginWorkbench agentTask={{ ...binding('confirmation'), images: [] }} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Second' })).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: 'Second' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Second' }).getAttribute('aria-pressed')).toBe('true'));
  const submit = await screen.findByRole('button', { name: /生成|generate/i });
  await waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(submit);
  expect(startPluginJob).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('cancel generation'));
  expect(startPluginJob).not.toHaveBeenCalled();
  fireEvent.click(submit);
  fireEvent.click(screen.getByText('confirm generation'));
  expect(startPluginJob).toHaveBeenCalledTimes(1);
  expect(vi.mocked(startPluginJob).mock.calls[0][0].job.pluginId).toBe('second');
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('restores the task prompt, selected model and media without affecting another task', async () => {
  const first = render(<PluginWorkbench agentTask={binding('one')} />);
  await waitFor(() => expect(screen.getByTestId('media-images').textContent).toContain('source.png'));
  const prompt = screen.getByRole('textbox');
  fireEvent.change(prompt, { target: { value: 'edited' } });
  fireEvent.click(screen.getByText('switch model'));
  await waitFor(() => expect(screen.getByText(/model-b/)).toBeTruthy());
  first.unmount();
  const other = render(<PluginWorkbench agentTask={binding('two')} />);
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('prompt two'));
  other.unmount();
  render(<PluginWorkbench agentTask={binding('one')} />);
  await waitFor(() => expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toBe('edited'));
  expect(screen.getByText(/model-b/)).toBeTruthy();
  expect(screen.getByTestId('media-images').textContent).toContain('source.png');
});

it('distributes images across slots and retains unassigned images in the draft', async () => {
  const task = binding('multiple');
  task.images = [0, 1, 2].map(index => ({ ...task.images[0], id: String(index), name: `${index}.png` }));
  const view = render(<PluginWorkbench agentTask={task} />);
  await waitFor(() => expect(screen.getByTestId('media-last').textContent).toBe('1.png'));
  expect(screen.getByTestId('media-images').textContent).toBe('0.png');
  await waitFor(async () => expect(await loadWorkbenchDraft('plugin:["session","multiple","test"]')).toEqual(expect.objectContaining({ seedApplied: false, seedAppliedCount: 2 })));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toBeTruthy());
  view.unmount();
  render(<PluginWorkbench agentTask={task} />);
  await waitFor(() => expect(screen.getByTestId('media-last').textContent).toBe('1.png'));
  expect(screen.getByTestId('media-images').textContent).toBe('0.png');
});
