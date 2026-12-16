import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

vi.mock('../CanvasEditor', () => ({ CanvasEditor: ({ projectId, agentTask }: { projectId: string; agentTask?: AgentWorkbenchBinding }) => <div data-testid="editor">{projectId}:{agentTask?.task.id}</div> }));
vi.mock('../CanvasProjectAgent', () => ({ CanvasProjectAgent: ({ sessionId }: { sessionId: string }) => <div data-testid="canvas-project-agent" data-session-id={sessionId} /> }));
vi.mock('../components/canvas-thumbnail', () => ({ CanvasThumbnail: () => null }));
vi.mock('../lib/localforage-storage', () => ({ localForageStorage: { getItem: vi.fn(async () => null), setItem: vi.fn(async () => {}), removeItem: vi.fn(async () => {}) } }));
vi.mock('../lib/canvas-storage-gc', () => ({ cleanupUnusedCanvasStorage: vi.fn() }));
vi.mock('@/lib/i18n', () => ({ useI18n: () => ({ locale: 'en', t: (key: string) => key }), getIntlLocale: () => 'en', t: (key: string) => key }));

import { CanvasWorkspace } from '../CanvasWorkspace';
import { useCanvasStore } from '../stores/use-canvas-store';

const props = { wideMode: true, onConfigureApiKey: vi.fn(), onEnableWideMode: vi.fn(), showToast: vi.fn() };
const binding = (id: string): AgentWorkbenchBinding => ({ task: { id, intent: 'canvas', prompt: '', action: 'create', imageIds: [], status: 'pending' }, sessionId: 'session', images: [], onUpdate: vi.fn() });

describe('canvas agent tasks', () => {
  beforeEach(() => {
    localStorage.clear();
    useCanvasStore.setState({ hydrated: true, projects: [] });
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
    await waitFor(() => expect(screen.getByText('canvas.newCanvas').closest('button')).not.toBeDisabled());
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

  it('keeps a single canvas agent session per project without an internal history rail', async () => {
    render(<CanvasWorkspace {...props} />);
    await waitFor(() => expect(screen.getByText('canvas.newCanvas').closest('button')).not.toBeDisabled());
    fireEvent.click(screen.getByText('canvas.newCanvas'));
    await waitFor(() => expect(useCanvasStore.getState().projects).toHaveLength(1));
    const projectId = useCanvasStore.getState().projects[0].id;
    expect(screen.getByTestId('canvas-project-agent')).toHaveAttribute('data-session-id', `canvas:${projectId}`);
    expect(screen.queryByRole('tab', { name: '聊天' })).not.toBeInTheDocument();
  });
});
