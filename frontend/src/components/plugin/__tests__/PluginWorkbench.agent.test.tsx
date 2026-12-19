import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PluginWorkbench } from '@/components/plugin/PluginWorkbench';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import { loadWorkbenchDraft } from '@/lib/workbench-task-draft-store';
import { startPluginJob } from '@/lib/plugin-upload-runner';
import { getPluginRegistrySnapshot, getPluginRegistryServerSnapshot } from '@/lib/plugin-registry-client';
import { addPluginJob, __resetPluginJobsCacheForTests, updatePluginJob } from '@/lib/plugin-job-store';
import { setLocale } from '@/lib/i18n';
import { getBuiltinSkills } from '@/lib/nova-skills';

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
  return { subscribePluginRegistry: () => () => {}, getPluginRegistrySnapshot: vi.fn(() => snapshot), getPluginRegistryServerSnapshot: vi.fn(() => snapshot),
    loadPluginRegistry: async () => snapshot, getLastUsedPluginId: () => '', setLastUsedPluginId: vi.fn(),
    subscribePluginCredentials: () => () => {}, getCredentialVersion: () => 0, getPluginCredential: () => ({ apiKey: 'test', baseUrl: 'https://example.test' }) };
});
vi.mock('@/components/plugin/SchemaToolbar', () => ({
  SchemaIcon: () => null,
  SchemaToolbar: ({ onFacetChange, onParallelChange }: { onFacetChange: (key: string, value: string) => void; onParallelChange: (count: number) => void }) => <>
    <button onClick={() => onFacetChange('tier', 'b')}>switch model</button>
    <button onClick={() => onParallelChange(3)}>parallel three</button>
  </>,
}));
vi.mock('@/components/plugin/SchemaMediaField', async importOriginal => ({
  ...await importOriginal<typeof import('@/components/plugin/SchemaMediaField')>(),
  SchemaMediaField: ({ items, field, onPick }: { items: { file: File }[]; field: { key: string }; onPick: (files: File[]) => void }) => <>
    <div data-testid={`media-${field.key}`}>{items.map(item => item.file.name).join(',')}</div>
    <button type="button" onClick={() => onPick([new File(['reference'], 'reference.png', { type: 'image/png' })])}>pick {field.key}</button>
  </>,
}));
vi.mock('@/lib/image-compress', () => ({ compressImageToWebp: async (file: File) => ({ file }) }));
vi.mock('@/lib/plugin-upload-runner', () => ({
  startPluginJob: vi.fn(),
  canRetry: () => false,
  getUploadProgress: () => null,
  subscribeUploadProgress: () => () => {},
  retryPluginJob: vi.fn(),
}));
vi.mock('@/components/workspace/dialogs/GenerationConfirmDialog', () => ({ GenerationConfirmDialog: ({ onConfirm, onCancel }: { onConfirm: () => void; onCancel: () => void }) => <div role="dialog"><button onClick={onConfirm}>confirm generation</button><button onClick={onCancel}>cancel generation</button></div> }));

function binding(id: string): AgentWorkbenchBinding {
  return { sessionId: 'session', onUpdate: vi.fn(), images: [{ id: 'image', name: 'source.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AA==' }],
    task: { id, intent: 'video', prompt: `prompt ${id}`, imageIds: ['image'], status: 'pending', parameters: { model: 'model-a' } } };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  __resetPluginJobsCacheForTests();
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
  fireEvent.input(prompt, { target: { textContent: 'edited' } });
  fireEvent.click(screen.getByText('switch model'));
  await waitFor(() => expect(screen.getByText(/model-b/)).toBeTruthy());
  first.unmount();
  const other = render(<PluginWorkbench agentTask={binding('two')} />);
  await waitFor(() => expect(screen.getByRole('textbox').textContent).toBe('prompt two'));
  other.unmount();
  render(<PluginWorkbench agentTask={binding('one')} />);
  await waitFor(() => expect(screen.getByRole('textbox').textContent).toBe('edited'));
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

async function chooseSecondPlugin() {
  fireEvent.click(await screen.findByRole('combobox'));
  const option = await screen.findByRole('option', { name: 'Second' });
  fireEvent.pointerDown(option);
  fireEvent.pointerUp(option);
  fireEvent.click(option);
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveTextContent('Second'));
}

it('opens the selected job after confirmation and restores its plugin parameters on reuse', async () => {
  const onSpaceJobChange = vi.fn();
  const modeSwitch = <button type="button">Video mode</button>;
  const view = render(<PluginWorkbench space spaceModeSwitch={modeSwitch} onSpaceJobChange={onSpaceJobChange} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Video mode' })).toBeTruthy());
  await chooseSecondPlugin();
  fireEvent.input(screen.getByRole('textbox', { name: 'Prompt' }), { target: { textContent: 'new video prompt' } });
  fireEvent.click(screen.getByText('switch model'));
  const submit = screen.getByRole('button', { name: /生成|generate/i });
  fireEvent.click(submit);
  expect(onSpaceJobChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('confirm generation'));
  const job = vi.mocked(startPluginJob).mock.calls[0][0].job;
  expect(onSpaceJobChange).toHaveBeenCalledWith(job.id);
  expect(job.pluginId).toBe('second');

  act(() => addPluginJob(job));
  view.rerender(<PluginWorkbench space spaceModeSwitch={modeSwitch} spaceJobId={job.id} onSpaceJobChange={onSpaceJobChange} />);
  expect(screen.queryByRole('textbox', { name: 'Prompt' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Video mode' })).toBeTruthy();

  act(() => updatePluginJob(job.id, {
    status: 'completed',
    assets: [
      { kind: 'video', url: 'https://example.test/first.mp4' },
      { kind: 'video', url: 'https://example.test/second.mp4' },
    ],
  }));
  expect(document.querySelector('video')?.getAttribute('src')).toBe('https://example.test/first.mp4');
  fireEvent.click(screen.getByRole('button', { name: /成片 2|Output 2/ }));
  expect(document.querySelector('video')?.getAttribute('src')).toBe('https://example.test/second.mp4');
  fireEvent.click(screen.getByRole('button', { name: /重用参数|复用参数|Reuse/ }));
  expect(onSpaceJobChange).toHaveBeenLastCalledWith(null);
  view.rerender(<PluginWorkbench space spaceModeSwitch={modeSwitch} onSpaceJobChange={onSpaceJobChange} />);
  expect(screen.getByRole('combobox')).toHaveTextContent('Second');
  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('new video prompt');
  fireEvent.input(screen.getByRole('textbox', { name: 'Prompt' }), { target: { textContent: 'edited reused prompt' } });
  view.rerender(<PluginWorkbench space={false} onSpaceJobChange={onSpaceJobChange} />);
  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('edited reused prompt');
  view.rerender(<PluginWorkbench space onSpaceJobChange={onSpaceJobChange} />);
  expect(screen.getByRole('textbox', { name: 'Prompt' }).textContent).toBe('edited reused prompt');
});

it('applies a video skill and preserves the complete plugin draft across both UI switches', async () => {
  const modeSwitch = <button type="button">Video mode</button>;
  const view = render(<PluginWorkbench space spaceModeSwitch={modeSwitch} />);
  await chooseSecondPlugin();
  fireEvent.click(screen.getByText('switch model'));
  fireEvent.click(screen.getByText('parallel three'));
  fireEvent.click(screen.getByText('pick images'));
  await waitFor(() => expect(screen.getByTestId('media-images').textContent).toBe('reference.png'));
  const prompt = screen.getByRole('textbox', { name: 'Prompt' });
  fireEvent.input(prompt, { target: { textContent: 'original draft' } });

  const skill = getBuiltinSkills('zh-CN').find(item => item.mediaType === 'video')!;
  const card = screen.getByRole('heading', { name: skill.title }).closest('article')!;
  fireEvent.click(within(card).getByRole('button', { name: '使用' }));
  expect(prompt.textContent).toBe(skill.promptTemplate);
  expect(screen.getByTestId('media-images').textContent).toBe('reference.png');
  view.rerender(<PluginWorkbench space={false} spaceModeSwitch={modeSwitch} />);
  expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(prompt);
  expect(prompt.textContent).toBe(skill.promptTemplate);
  expect(screen.getByTestId('media-images').textContent).toBe('reference.png');
  view.rerender(<PluginWorkbench space spaceModeSwitch={modeSwitch} />);
  expect(screen.getByRole('textbox', { name: 'Prompt' })).toBe(prompt);
  expect(screen.getByRole('combobox')).toHaveTextContent('Second');
  expect(screen.getByTestId('media-images').textContent).toBe('reference.png');
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /生成|generate/i }));
  fireEvent.click(screen.getByText('confirm generation'));
  const submission = vi.mocked(startPluginJob).mock.calls[0][0];
  expect(submission.job.prompt).toBe(skill.promptTemplate);
  expect(submission.job.model).toBe('model-b');
  expect(submission.job.pluginId).toBe('second');
  expect(submission.parallelCount).toBe(3);
  expect(submission.items.map(item => item.file.name)).toEqual(['reference.png']);
});

it('keeps mode switching and plugin settings reachable when no video plugin is installed', async () => {
  const original = getPluginRegistrySnapshot();
  const empty = { ...original, plugins: [] };
  vi.mocked(getPluginRegistrySnapshot).mockReturnValue(empty);
  vi.mocked(getPluginRegistryServerSnapshot).mockReturnValue(empty);
  try {
    const configure = vi.fn();
    render(<PluginWorkbench space spaceModeSwitch={<button type="button">Image mode</button>} onConfigureCredential={configure} />);
    expect(screen.getByRole('button', { name: 'Image mode' })).toBeTruthy();
    const settings = await screen.findByRole('button', { name: /打开插件设置|Open plugin settings/ });
    fireEvent.click(settings);
    expect(configure).toHaveBeenCalledOnce();
    act(() => setLocale('en'));
    expect(screen.getByRole('heading', { name: 'What video would you like to create?' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open plugin settings' })).toBeTruthy();
  } finally {
    cleanup();
    setLocale('zh-CN');
    vi.mocked(getPluginRegistrySnapshot).mockReturnValue(original);
    vi.mocked(getPluginRegistryServerSnapshot).mockReturnValue(original);
  }
});
