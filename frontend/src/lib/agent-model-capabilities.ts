import type { TextProviderProtocol } from '@/lib/nova-text-protocol';

export const AGENT_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AgentReasoningEffort = typeof AGENT_REASONING_EFFORTS[number];
export const DEFAULT_AGENT_REASONING_EFFORTS: AgentReasoningEffort[] = ['low', 'medium', 'high'];
export const DEEPSEEK_REASONING_EFFORTS: AgentReasoningEffort[] = ['low', 'medium', 'high', 'max'];
export const EFFORT_KEYS = { low: 'agent.effortLow', medium: 'agent.effortMedium', high: 'agent.effortHigh', xhigh: 'agent.effortXHigh', max: 'agent.effortMax' } as const;

export function normalizeReasoningEfforts(raw: unknown): AgentReasoningEffort[] {
  return Array.isArray(raw)
    ? AGENT_REASONING_EFFORTS.filter(effort => raw.includes(effort))
    : [...DEFAULT_AGENT_REASONING_EFFORTS];
}

type ReasoningKind = 'openai' | 'anthropic-adaptive' | 'anthropic-budget' | 'gemini-level' | 'gemini-budget';

function reasoningKind(protocol: TextProviderProtocol, modelId: string): ReasoningKind | undefined {
  const model = modelId.toLowerCase();
  if (protocol === 'google-gemini') {
    if (/gemini-3(?:[.-]|$)/.test(model)) return 'gemini-level';
    if (/gemini-2\.5(?:[.-]|$)/.test(model)) return 'gemini-budget';
    return undefined;
  }
  if (protocol === 'anthropic-messages') {
    if (/claude-(?:opus|sonnet)-4[-.](?:[6-9]|\d{2,})(?:\D|$)/.test(model) || /claude-(?:opus|sonnet|haiku)-[5-9]/.test(model)) return 'anthropic-adaptive';
    if (/claude-(?:opus|sonnet|haiku)-4(?:\D|$)|claude-3[-.]7/.test(model)) return 'anthropic-budget';
    return undefined;
  }
  if (/(?:^|[/:])(?:gpt-[5-9](?:\D|$)|o[134](?:\D|$))/.test(model)) return 'openai';
  return undefined;
}

export function getAgentReasoningEfforts(protocol: TextProviderProtocol, modelId: string, configured?: readonly AgentReasoningEffort[]): readonly AgentReasoningEffort[] {
  if (configured !== undefined) return configured;
  if (/deepseek/i.test(modelId)) return DEEPSEEK_REASONING_EFFORTS;
  const kind = reasoningKind(protocol, modelId);
  if (kind === 'gemini-level' && /gemini-3[^/]*pro/i.test(modelId)) return ['low', 'high'];
  return kind ? DEFAULT_AGENT_REASONING_EFFORTS : [];
}

export function resolveAgentReasoningEffort(protocol: TextProviderProtocol, modelId: string, effort: AgentReasoningEffort, configured?: readonly AgentReasoningEffort[]): AgentReasoningEffort | undefined {
  const allowed = getAgentReasoningEfforts(protocol, modelId, configured);
  return allowed.includes(effort) ? effort : allowed.includes('low') ? 'low' : allowed.includes('medium') ? 'medium' : allowed[0];
}

export function agentReasoningRequestFields(protocol: TextProviderProtocol, modelId: string, effort: AgentReasoningEffort = 'low', summary = true, configured?: readonly AgentReasoningEffort[]) {
  const selected = resolveAgentReasoningEffort(protocol, modelId, effort, configured);
  if (!selected) return {};
  const kind = reasoningKind(protocol, modelId) ?? (protocol === 'google-gemini' ? 'gemini-level' : protocol === 'anthropic-messages' ? 'anthropic-adaptive' : 'openai');
  switch (kind) {
    case 'openai':
      return protocol === 'openai-responses'
        ? { reasoning: { effort: selected, ...(summary ? { summary: 'detailed' } : {}) } }
        : { reasoning_effort: selected };
    case 'anthropic-adaptive':
      return { thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: selected === 'xhigh' ? 'max' : selected } };
    case 'anthropic-budget':
      return { thinking: { type: 'enabled', budget_tokens: selected === 'low' ? 1024 : selected === 'medium' ? 2048 : 3072 } };
    case 'gemini-level':
      return { thinkingConfig: { thinkingLevel: selected === 'low' ? 'LOW' : selected === 'medium' && !/gemini-3[^/]*pro/i.test(modelId) ? 'MEDIUM' : 'HIGH', includeThoughts: summary } };
    case 'gemini-budget':
      return { thinkingConfig: { thinkingBudget: selected === 'low' ? 1024 : selected === 'medium' ? 4096 : 8192, includeThoughts: summary } };
    default:
      return {};
  }
}
