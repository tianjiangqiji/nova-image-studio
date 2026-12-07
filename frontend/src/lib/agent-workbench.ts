import type { PromptWithKey } from '@/lib/prompt-gallery-data';
import type { RefImageData } from '@/lib/job-store';
export { discardAgentWorkbenchTask } from '@/lib/agent-workbench-discard';

export const AGENT_WORKBENCH_INTENTS = ['gif', 'reverse-prompt', 'video', 'prompt-gallery', 'slice', 'canvas', 'assets'] as const;
export type AgentWorkbenchIntent = (typeof AGENT_WORKBENCH_INTENTS)[number];
export type AgentWorkbenchStatus = 'pending' | 'running' | 'review' | 'completed' | 'failed' | 'cancelled';
export type AgentWorkbenchAction = 'search' | 'save' | 'open' | 'create' | 'import' | 'split' | 'reconstruct';

export interface AgentWorkbenchTask {
  id: string;
  intent: AgentWorkbenchIntent;
  prompt: string;
  query?: string;
  target?: string;
  action?: AgentWorkbenchAction;
  parameters?: Record<string, string | number | boolean>;
  imageIds: string[];
  status: AgentWorkbenchStatus;
  resourceId?: string;
  result?: string;
  recommendations?: PromptWithKey[];
  recommendationSource?: 'ai' | 'local';
  error?: string;
}

export type AgentWorkbenchUpdate = Partial<Pick<AgentWorkbenchTask, 'status' | 'resourceId' | 'result' | 'error' | 'recommendations' | 'recommendationSource'>>;

export interface AgentWorkbenchBinding {
  task: AgentWorkbenchTask;
  sessionId: string;
  images: RefImageData[];
  onUpdate: (update: AgentWorkbenchUpdate) => void | Promise<void>;
}

export function isAgentWorkbenchIntent(intent: string): intent is AgentWorkbenchIntent {
  return (AGENT_WORKBENCH_INTENTS as readonly string[]).includes(intent);
}
