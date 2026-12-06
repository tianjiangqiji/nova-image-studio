import type { AgentMessage } from './agent-chat-config';

/** 与绘图 Agent 保持同一套预算：超过提醒线开始折叠，逼近硬上限必须折叠 */
export const AGENT_CONTEXT_WARN_TOKENS = 140_000;
export const AGENT_CONTEXT_HARD_TOKENS = 175_000;
/** 折叠后保留的目标体量，留出本轮回复与工具结果的空间 */
export const AGENT_CONTEXT_TARGET_TOKENS = 110_000;

/** 粗略估算：CJK 每字约 1 token，拉丁文本每 4 字符约 1 token */
export function estimateAgentTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (const char of text) {
    const code = char.codePointAt(0) || 0;
    if (
      (code >= 0x3040 && code <= 0x30ff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0xac00 && code <= 0xd7af)
      || (code >= 0xf900 && code <= 0xfaff)
    ) cjk += 1;
  }
  const rest = Math.max(0, text.length - cjk);
  return cjk + Math.ceil(rest / 4);
}

export interface AgentHistoryFit {
  history: AgentMessage[];
  /** 被折叠掉的条数；0 表示未折叠 */
  dropped: number;
  estimatedTokens: number;
}

/**
 * 只裁剪「喂给模型」的副本：界面消息一条不动。
 * 保留最近对话，优先容纳最后一条消息；单条过长由请求层的硬上限负责拒绝。
 */
export function fitAgentHistoryToBudget(
  history: AgentMessage[],
  targetTokens = AGENT_CONTEXT_TARGET_TOKENS,
): AgentHistoryFit {
  const usable = history.filter(message => message.role !== 'context-divider' && message.role !== 'system-note' && message.text.trim().length > 0);
  const total = usable.reduce((sum, message) => sum + estimateAgentTokens(message.text), 0);
  if (total <= targetTokens) {
    return { history: usable.length === history.length ? history : usable, dropped: 0, estimatedTokens: total };
  }

  const markerText = (count: number) => `[Context] ${count} older messages were omitted. Ask for clarification if their details are required.`;
  let dropped = usable.length - 1;
  let used = estimateAgentTokens(usable[dropped].text);
  while (dropped > 0) {
    const nextUsed = used + estimateAgentTokens(usable[dropped - 1].text);
    const markerCost = dropped > 1 ? estimateAgentTokens(markerText(dropped - 1)) : 0;
    if (nextUsed + markerCost > targetTokens) break;
    used = nextUsed;
    dropped -= 1;
  }

  const kept = usable.slice(dropped);
  const text = markerText(dropped);
  const markerCost = estimateAgentTokens(text);
  if (dropped === 0 || used + markerCost > targetTokens) return { history: kept, dropped, estimatedTokens: used };
  return {
    history: [{ id: `agent-context-fold-${kept[0].id}`, role: 'user', text, createdAt: kept[0].createdAt }, ...kept],
    dropped,
    estimatedTokens: used + markerCost,
  };
}
