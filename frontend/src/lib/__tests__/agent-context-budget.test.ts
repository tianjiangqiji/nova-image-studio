import { describe, expect, it } from 'vitest';
import { estimateAgentTokens, fitAgentHistoryToBudget } from '../agent-context-budget';
import type { AgentMessage } from '../agent-chat-config';

function message(role: AgentMessage['role'], text: string, id: string): AgentMessage {
  return { id, role, text, createdAt: 1 };
}

describe('agent context budget', () => {
  it('estimates CJK at roughly one token per character', () => {
    expect(estimateAgentTokens('你好世界')).toBe(4);
    expect(estimateAgentTokens('')).toBe(0);
    expect(estimateAgentTokens('abcd')).toBe(1);
  });

  it('keeps short histories untouched', () => {
    const history = [message('user', '你好', 'a'), message('assistant', '在的', 'b')];
    const fit = fitAgentHistoryToBudget(history, 100);
    expect(fit.dropped).toBe(0);
    expect(fit.history).toBe(history);
  });

  it('folds old turns into one marker while keeping the tail', () => {
    const history = Array.from({ length: 40 }, (_, i) =>
      message(i % 2 === 0 ? 'user' : 'assistant', 'x'.repeat(4000), `m${i}`));
    const fit = fitAgentHistoryToBudget(history, 2000);
    expect(fit.dropped).toBeGreaterThan(0);
    expect(fit.history[0].role).toBe('user');
    expect(fit.history[0].id).toContain('agent-context-fold-');
    expect(fit.history.slice(1).every(item => item.id.startsWith('m'))).toBe(true);
    expect(fit.history).toHaveLength(2);
    expect(fit.estimatedTokens).toBe(fit.history.reduce((sum, item) => sum + estimateAgentTokens(item.text), 0));
    expect(fit.estimatedTokens).toBeLessThanOrEqual(2000);
  });

  it('retains an oversized final request for the request-level hard limit', () => {
    const last = message('user', 'x'.repeat(4000), 'last');
    const fit = fitAgentHistoryToBudget([message('user', 'old', 'first'), last], 500);
    expect(fit.history).toEqual([last]);
    expect(fit.dropped).toBe(1);
    expect(fit.estimatedTokens).toBe(1000);
  });

  it('drops context dividers from the model-facing copy', () => {
    const history = [
      message('user', '旧话题', 'a'),
      message('context-divider', '已清空', 'b'),
      message('user', '新话题', 'c'),
    ];
    const fit = fitAgentHistoryToBudget(history, 100_000);
    expect(fit.history.map(item => item.id)).toEqual(['a', 'c']);
  });
});
