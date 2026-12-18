import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PluginHistoryList } from '@/components/plugin/PluginHistoryList';
import { addPluginJob, __resetPluginJobsCacheForTests, updatePluginJob, type PluginJob } from '@/lib/plugin-job-store';
import { getPluginTask, probeMediaUrl } from '@/lib/plugin-task-client';
import type { AgentWorkbenchBinding } from '@/lib/agent-workbench';

vi.mock('@/lib/plugin-task-client', () => ({ getPluginTask: vi.fn(), ackPluginTask: vi.fn(), probeMediaUrl: vi.fn() }));
vi.mock('@/lib/plugin-upload-runner', async original => ({ ...await original<typeof import('@/lib/plugin-upload-runner')>(), canRetry: () => false, retryPluginJob: vi.fn(), reconcileInterruptedUploads: vi.fn() }));

const job: PluginJob = {
  id: 'first', serverTaskId: 'server', status: 'processing', pluginId: 'plugin', pluginName: 'Plugin', pluginVersion: '1',
  model: 'model', modelLabel: 'Model', prompt: 'first prompt', facets: {}, fields: {}, paramSummary: [],
  estimatedCost: null, currency: 'USD', createdAt: new Date().toISOString(),
};
const task: AgentWorkbenchBinding = {
  sessionId: 'session', images: [], onUpdate: vi.fn(),
  task: { id: 'task', intent: 'video', prompt: '', imageIds: [], status: 'running', resourceId: 'first' },
};

beforeEach(() => { localStorage.clear(); __resetPluginJobsCacheForTests(); vi.clearAllMocks(); });
afterEach(cleanup);

it('shows only the bound job, follows its store updates and does not poll', async () => {
  addPluginJob(job);
  addPluginJob({ ...job, id: 'second', prompt: 'unrelated prompt' });
  render(<PluginHistoryList active={false} agentTask={task} />);
  expect(screen.getByText('first prompt')).toBeTruthy();
  expect(screen.queryByText('unrelated prompt')).toBeNull();
  act(() => updatePluginJob('first', { status: 'completed', assets: [{ kind: 'video', url: 'https://example.test/result.mp4' }] }));
  act(() => updatePluginJob('second', { status: 'completed', assets: [{ kind: 'video', url: 'https://example.test/other.mp4' }] }));
  vi.mocked(probeMediaUrl).mockResolvedValue(true);
  fireEvent.click(screen.getByRole('button', { name: '预览' }));
  await waitFor(() => expect(document.querySelector('video')?.getAttribute('src')).toBe('https://example.test/result.mp4'));
  expect(screen.getByText('1 / 1')).toBeTruthy();
  expect(task.onUpdate).not.toHaveBeenCalled();
  expect(getPluginTask).not.toHaveBeenCalled();
});

it('polls every active job in space without rendering the legacy history list', async () => {
  addPluginJob(job);
  addPluginJob({ ...job, id: 'digital', serverTaskId: 'digital-server', digitalHuman: { title: 'Digital human', script: 'Hello' } });
  vi.mocked(getPluginTask).mockResolvedValue({ id: 'server', status: 'completed', result: { assets: [{ kind: 'video', url: 'https://example.test/result.mp4' }] } });
  const { container } = render(<PluginHistoryList space active={false} />);
  expect(container.childElementCount).toBe(0);
  await waitFor(() => {
    expect(getPluginTask).toHaveBeenCalledWith('server');
    expect(getPluginTask).toHaveBeenCalledWith('digital-server');
  });
});
