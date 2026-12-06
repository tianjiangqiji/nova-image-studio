import { classifyIntentHeuristic } from './heuristics';
import { classifyIntentWithModel } from './classifier';
import type { AgentIntentResult, AgentIntentContext } from './types';
import type { TextModelConfig } from '@/lib/nova-models';

export * from './types';
export * from './heuristics';
export * from './classifier';

export interface RouteAgentIntentOptions {
  model?: Pick<TextModelConfig, 'protocol' | 'modelId' | 'apiKey' | 'baseUrl'> | null;
  signal?: AbortSignal;
  context?: AgentIntentContext;
  enabled?: boolean;
}

export async function routeAgentIntent(
  text: string,
  options: RouteAgentIntentOptions = {},
): Promise<AgentIntentResult> {
  if (options.enabled === false) return { intent: 'chat', source: 'heuristic', confidence: 1, prompt: text.trim() };
  const heuristic = classifyIntentHeuristic(text, options.context);
  if (!options.model || !text.trim()) return heuristic;
  const result = await classifyIntentWithModel(options.model, text, options.context, options.signal);
  if (!result) return { ...heuristic, source: 'fallback' };
  if (result.confidence < 0.6) return { intent: 'chat', confidence: result.confidence, source: 'model', prompt: text.trim() };
  if (result.intent === 'draw' && !result.canvas && heuristic.intent === 'draw') result.canvas = heuristic.canvas;
  return result;
}
