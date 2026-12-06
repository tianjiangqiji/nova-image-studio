import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReversePromptForm } from '@/components/ReversePromptForm';
import { streamReversePrompt, type StreamReverseCallbacks } from '@/lib/reverse-prompt-client';
import { loadReverseResults, saveReverseResult } from '@/lib/reverse-prompt-store';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

vi.mock('@/lib/model-endpoints', () => ({
  getConfiguredTextModel: () => ({ id: 'model', modelId: 'model', apiKey: 'test', baseUrl: 'https://example.test', name: 'Model', protocol: 'openai' }),
  getDefaultConfiguredTextModel: () => ({ id: 'model' }),
}));
vi.mock('@/lib/reverse-prompt-client', () => ({ streamReversePrompt: vi.fn(() => ({ abort: vi.fn(), promise: new Promise(() => {}) })) }));
vi.mock('@/lib/reverse-prompt-config', async original => ({
  ...await original<typeof import('@/lib/reverse-prompt-config')>(),
  getReversePromptModelOptionsList: () => [],
}));
vi.mock('@/lib/reverse-prompt-store', () => ({
  loadReverseResults: vi.fn().mockResolvedValue({ current: null, previous: null, draft: null }),
  saveReverseResult: vi.fn().mockResolvedValue(undefined), saveReverseDraft: vi.fn(), clearReverseDraft: vi.fn(),
}));

const image = { id: 'image', name: 'image.png', dataUrl: 'data:image/png;base64,AA==', mimeType: 'image/png' };
function binding(count: number): AgentWorkbenchBinding {
  return {
    sessionId: 'session', images: Array.from({ length: count }, () => image), onUpdate: vi.fn(),
    task: { id: 'task', intent: 'reverse-prompt', prompt: '反推', imageIds: Array.from({ length: count }, (_, index) => String(index)), status: 'pending' },
  };
}

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });
afterEach(cleanup);

describe('agent reverse task', () => {
  it.each([[false, 'completed'], [true, 'review']] as const)('restores persisted output with aborted=%s as %s', async (aborted, status) => {
    const task = binding(0);
    task.task.status = 'running';
    vi.mocked(loadReverseResults).mockResolvedValueOnce({ current: { text: 'saved', aborted } as never, previous: null, draft: null });
    render(<ReversePromptForm agentTask={task} />);
    await waitFor(() => expect(task.onUpdate).toHaveBeenCalledWith({ status, result: 'saved' }));
  });
  it.each([0, 2])('does not submit automatically with %i images', async count => {
    render(<ReversePromptForm agentTask={binding(count)} />);
    await waitFor(() => expect(loadReverseResults).toHaveBeenCalled());
    expect(streamReversePrompt).not.toHaveBeenCalled();
  });

  it('submits one image once and saves interrupted output when closed', async () => {
    const task = binding(1);
    const first = render(<ReversePromptForm agentTask={task} />);
    await waitFor(() => expect(streamReversePrompt).toHaveBeenCalledOnce());
    const callbacks = vi.mocked(streamReversePrompt).mock.calls[0][1] as StreamReverseCallbacks;
    act(() => callbacks.onDelta('partial'));
    first.unmount();
    expect(saveReverseResult).toHaveBeenCalledWith(expect.objectContaining({ text: 'partial', aborted: true }), JSON.stringify(['session', 'task']));
    expect(task.onUpdate).toHaveBeenCalledWith({ status: 'review', result: 'partial' });
    render(<ReversePromptForm agentTask={task} />);
    await waitFor(() => expect(loadReverseResults).toHaveBeenCalledTimes(2));
    expect(streamReversePrompt).toHaveBeenCalledOnce();
    act(() => callbacks.onDone('late'));
    expect(task.onUpdate).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'completed' }));
  });
});
