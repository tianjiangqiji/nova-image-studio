import type { DrawMode, DrawMotion, DrawCanvasSpec } from '@/lib/draw-agent/types';
import { AGENT_WORKBENCH_INTENTS, type AgentWorkbenchAction, type AgentWorkbenchTask } from '@/lib/agent-workbench';

export const AGENT_INTENTS = [
  'chat',
  'image',
  'draw',
  ...AGENT_WORKBENCH_INTENTS,
] as const;

export type AgentIntent = (typeof AGENT_INTENTS)[number];

export interface AgentIntentResult {
  intent: AgentIntent;
  confidence: number;
  source: 'heuristic' | 'model' | 'fallback';
  prompt: string;
  drawMode?: DrawMode;
  drawMotion?: DrawMotion;
  canvas?: DrawCanvasSpec;
  newCanvas?: boolean;
  query?: string;
  target?: string;
  action?: AgentWorkbenchAction;
  parameters?: AgentWorkbenchTask['parameters'];
  imageIds?: string[];
  resumeTaskId?: string;
}

export interface AgentIntentContext {
  history?: { role: string; text: string }[];
  images?: { imgId: string; description: string }[];
  selectedImageIds?: string[];
  drawArtifact?: { mode: DrawMode; motion: DrawMotion; canvas?: DrawCanvasSpec } | null;
  currentTask?: Pick<AgentWorkbenchTask, 'id' | 'intent' | 'prompt' | 'status' | 'imageIds' | 'query' | 'target' | 'action' | 'parameters'>;
  imageModels?: { id: string; name: string; modelId: string }[];
  videoModels?: { id: string; name: string; models: string[] }[];
}

export function isAgentIntent(value: unknown): value is AgentIntent {
  return typeof value === 'string' && (AGENT_INTENTS as readonly string[]).includes(value);
}
