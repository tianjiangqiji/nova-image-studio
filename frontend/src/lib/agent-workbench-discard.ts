import type { AgentWorkbenchTask } from '@/lib/agent-workbench';
import { discardWorkbenchScope, waitForWorkbenchWrites } from '@/lib/agent-workbench-lifecycle';
import { discardWorkbenchDrafts } from '@/lib/workbench-task-draft-store';
import { discardReverseScope } from '@/lib/reverse-prompt-store';
import { loadActiveGifJob, saveActiveGifJob } from '@/lib/gif-job-store';
import { deleteStoredBlobs } from '@/lib/image-downloader';

export async function discardAgentWorkbenchTask(task: AgentWorkbenchTask, sessionId: string): Promise<void> {
  if (task.intent !== 'gif' && task.intent !== 'reverse-prompt' && task.intent !== 'video') return;
  const scope = JSON.stringify([sessionId, task.id]);
  discardWorkbenchScope(scope);
  if (task.intent === 'gif') {
    const job = loadActiveGifJob(scope);
    saveActiveGifJob(null, scope);
    localStorage.removeItem(`nova-gif-settings:${scope}`);
    await waitForWorkbenchWrites(scope);
    await Promise.all([discardWorkbenchDrafts(scope), job ? deleteStoredBlobs(job.id, 2) : Promise.resolve()]);
    return;
  }
  if (task.intent === 'reverse-prompt') {
    localStorage.removeItem(`nova-reverse-prompt-settings:${scope}`);
    localStorage.removeItem(`nova-reverse-auto:${scope}`);
    await discardReverseScope(scope);
    return;
  }
  await discardWorkbenchDrafts(scope);
}
