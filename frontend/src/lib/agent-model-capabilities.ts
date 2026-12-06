import type { TextProviderProtocol } from '@/lib/nova-text-protocol';

export type AgentReasoningEffort = 'low' | 'medium' | 'high';
const EFFORTS: readonly AgentReasoningEffort[] = ['low', 'medium', 'high'];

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

export function getAgentReasoningEfforts(protocol: TextProviderProtocol, modelId: string): readonly AgentReasoningEffort[] {
  const kind = reasoningKind(protocol, modelId);
  if (kind === 'gemini-level' && /gemini-3[^/]*pro/i.test(modelId)) return ['low', 'high'];
  return kind ? EFFORTS : [];
}

export function resolveAgentReasoningEffort(protocol: TextProviderProtocol, modelId: string, effort: AgentReasoningEffort): AgentReasoningEffort | undefined {
  const allowed = getAgentReasoningEfforts(protocol, modelId);
  return allowed.includes(effort) ? effort : allowed.includes('medium') ? 'medium' : allowed[0];
}

export function agentReasoningRequestFields(protocol: TextProviderProtocol, modelId: string, effort: AgentReasoningEffort = 'medium', summary = true) {
  const selected = resolveAgentReasoningEffort(protocol, modelId, effort);
  if (!selected) return {};
  switch (reasoningKind(protocol, modelId)) {
    case 'openai':
      return protocol === 'openai-responses'
        ? { reasoning: { effort: selected, ...(summary ? { summary: 'detailed' } : {}) } }
        : { reasoning_effort: selected };
    case 'anthropic-adaptive':
      return { thinking: { type: 'adaptive', display: 'summarized' }, output_config: { effort: selected } };
    case 'anthropic-budget':
      return { thinking: { type: 'enabled', budget_tokens: selected === 'low' ? 1024 : selected === 'medium' ? 2048 : 3072 } };
    case 'gemini-level':
      return { thinkingConfig: { thinkingLevel: selected.toUpperCase(), includeThoughts: summary } };
    case 'gemini-budget':
      return { thinkingConfig: { thinkingBudget: selected === 'low' ? 1024 : selected === 'medium' ? 4096 : 8192, includeThoughts: summary } };
    default:
      return {};
  }
}
