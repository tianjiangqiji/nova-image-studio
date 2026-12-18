import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';
import type { StreamAgentCallbacks, StreamAgentInput } from '@/lib/agent-chat-client';

const loadHistory = vi.hoisted(() => vi.fn());
const saveMessage = vi.hoisted(() => vi.fn(async () => {}));
const streamChat = vi.hoisted(() => vi.fn());
const configuredModel = vi.hoisted(() => ({
  apiKey: 'project-agent-key', modelId: 'provider-model', protocol: 'openai-chat-completions', baseUrl: 'https://provider.example/v1',
}));
vi.mock('@/lib/agent-context-store', () => ({ loadAgentSession: loadHistory, putMessage: saveMessage }));
vi.mock('@/lib/agent-chat-client', () => ({ streamAgentChat: streamChat }));
vi.mock('@/lib/model-endpoints', async () => {
  const actual = await vi.importActual<typeof import('@/lib/model-endpoints')>('@/lib/model-endpoints');
  return { ...actual, getDefaultConfiguredTextModel: () => configuredModel };
});

vi.mock('../CanvasEditor', () => ({ CanvasEditor: ({ projectId, agentTask }: { projectId: string; agentTask?: AgentWorkbenchBinding }) => <div data-testid="editor">{projectId}:{agentTask?.task.id}</div> }));
vi.mock('../components/canvas-thumbnail', () => ({ CanvasThumbnail: () => null }));
vi.mock('../lib/localforage-storage', () => ({ localForageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) } }));
vi.mock('../lib/canvas-storage-gc', () => ({ cleanupUnusedCanvasStorage: vi.fn() }));
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ locale: 'en', t: (key: string) => key }), getIntlLocale: () => 'en', t: (key: string) => key }));

import { CanvasWorkspace } from '../CanvasWorkspace';
import { CanvasProjectAgent } from '../CanvasProjectAgent';
import { useCanvasStore } from '../stores/use-canvas-store';

const props = { wideMode: true, onConfigureApiKey: vi.fn(), onEnableWideMode: vi.fn(), showToast: vi.fn() };
const binding = (id: string): AgentWorkbenchBinding => ({ task: { id, intent: 'canvas', prompt: '', action: 'create', imageIds: [], status: 'pending' }, sessionId: 'session', images: [], onUpdate: vi.fn() });

describe('canvas agent tasks', () => {
  beforeEach(() => {
    useCanvasStore.setState({ hydrated: true, projects: [] });
    loadHistory.mockReset().mockImplementation(async (sessionId: string) => ({
      messages: [{ id: sessionId, role: 'assistant', text: sessionId, createdAt: 1 }], images: [], imageModel: null,
    }));
    saveMessage.mockClear();
    streamChat.mockReset().mockReturnValue({ abort: vi.fn(), promise: Promise.resolve() });
  });

  it('keeps project chat history and the draft isolated while showing and closing the Space sidebar', async () => {
    const first = useCanvasStore.getState().createProject('First');
    const second = useCanvasStore.getState().createProject('Second');
    const { rerender } = render(<CanvasWorkspace {...props} space openProjectRequest={{ id: first }} />);
    await screen.findByText(`canvas:${first}`);
    fireEvent.change(screen.getByRole('textbox', { name: 'Canvas Agent message' }), { target: { value: 'Unsent draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close Canvas Agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Canvas Agent' }));
    expect(screen.getByRole('textbox', { name: 'Canvas Agent message' })).toHaveValue('Unsent draft');
    rerender(<CanvasWorkspace {...props} space openProjectRequest={{ id: second }} />);
    await screen.findByText(`canvas:${second}`);
    expect(screen.queryByText(`canvas:${first}`)).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Canvas Agent message' })).toHaveValue('');
    expect(loadHistory).toHaveBeenCalledWith(`canvas:${first}`);
    expect(loadHistory).toHaveBeenCalledWith(`canvas:${second}`);
  });

  it('passes the configured provider and real canvas tools to the project Agent stream', async () => {
    const id = useCanvasStore.getState().createProject('Agent project');
    const project = useCanvasStore.getState().openProject(id)!;
    const editorRef = { current: { read: () => project, apply: vi.fn(() => true), deleteNodes: vi.fn(() => true) } };
    let callbacks: StreamAgentCallbacks | undefined;
    streamChat.mockImplementation((_input: StreamAgentInput, handlers: StreamAgentCallbacks) => {
      callbacks = handlers;
      return { abort: vi.fn(), promise: Promise.resolve() };
    });
    render(<CanvasProjectAgent project={project} editorRef={editorRef} onConfigureApiKey={vi.fn()} onClose={vi.fn()} />);
    await screen.findByText(`canvas:${id}`);
    fireEvent.change(screen.getByRole('textbox', { name: 'Canvas Agent message' }), { target: { value: 'Create a storyboard' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(streamChat).toHaveBeenCalledWith(expect.objectContaining({
      apiKey: configuredModel.apiKey,
      model: configuredModel.modelId,
      protocol: configuredModel.protocol,
      modelCatalog: [],
      extraTools: expect.arrayContaining([expect.objectContaining({ name: 'canvas_create_nodes' })]),
      executeTool: expect.any(Function),
    }), expect.any(Object), configuredModel.baseUrl);
    await act(async () => { callbacks?.onDone('Storyboard created.', null); });
    expect(screen.getByText('Storyboard created.')).toBeInTheDocument();
    expect(saveMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'user', text: 'Create a storyboard' }), `canvas:${id}`);
    expect(saveMessage).toHaveBeenCalledWith(expect.objectContaining({ role: 'assistant', text: 'Storyboard created.' }), `canvas:${id}`);
  });

  it('creates once across rerenders and does not replace a busy editor', async () => {
    const first = binding('first');
    const { rerender } = render(<CanvasWorkspace {...props} agentTask={first} />);
    await waitFor(() => expect(useCanvasStore.getState().projects).toHaveLength(1));
    const id = useCanvasStore.getState().projects[0].id;
    await waitFor(() => expect(screen.getByTestId('editor')).toHaveTextContent(`${id}:first`));
    rerender(<CanvasWorkspace {...props} agentTask={{ ...first }} />);
    const second = binding('second');
    rerender(<CanvasWorkspace {...props} agentTask={second} />);
    await waitFor(() => expect(second.onUpdate).toHaveBeenCalledWith({ status: 'review' }));
    expect(useCanvasStore.getState().projects).toHaveLength(1);
    expect(screen.getByTestId('editor')).toHaveTextContent(id);
    rerender(<CanvasWorkspace {...props} agentTask={first} />);
    expect(useCanvasStore.getState().projects).toHaveLength(1);
  });

  it('keeps the ordinary new canvas action available without a task', async () => {
    render(<CanvasWorkspace {...props} />);
    fireEvent.click(screen.getByText('canvas.newCanvas'));
    await waitFor(() => expect(useCanvasStore.getState().projects).toHaveLength(1));
    expect(screen.getByTestId('editor')).toHaveTextContent(useCanvasStore.getState().projects[0].id);
  });

  it('creates a project with the name requested by the agent', async () => {
    const task = binding('named');
    task.task.target = 'Campaign';
    render(<CanvasWorkspace {...props} agentTask={task} />);
    await waitFor(() => expect(useCanvasStore.getState().projects[0]?.title).toBe('Campaign'));
    expect(task.onUpdate).toHaveBeenCalledWith({ status: 'completed', resourceId: useCanvasStore.getState().projects[0].id });
  });
});
