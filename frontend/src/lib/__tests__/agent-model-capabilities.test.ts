import { describe, expect, it } from 'vitest';
import { agentReasoningRequestFields, getAgentReasoningEfforts, normalizeReasoningEfforts, resolveAgentReasoningEffort } from '@/lib/agent-model-capabilities';

describe('Agent text model capabilities', () => {
  it('uses manually configured levels for custom and GPT models, including disabling reasoning', () => {
    expect(normalizeReasoningEfforts(undefined)).toEqual(['low', 'medium', 'high']);
    expect(normalizeReasoningEfforts(['max', 'xhigh', 'max', 'invalid'])).toEqual(['xhigh', 'max']);
    expect(getAgentReasoningEfforts('openai-responses', 'gpt-5.4', ['max'])).toEqual(['max']);
    expect(agentReasoningRequestFields('openai-chat-completions', 'custom-model', 'xhigh', true, ['xhigh', 'max'])).toEqual({ reasoning_effort: 'xhigh' });
    expect(agentReasoningRequestFields('openai-responses', 'gpt-5.4', 'high', true, ['max'])).toEqual({ reasoning: { effort: 'max', summary: 'detailed' } });
    expect(agentReasoningRequestFields('openai-responses', 'gpt-5.4', 'high', true, [])).toEqual({});
  });
  it('omits reasoning fields for ordinary models', () => {
    expect(getAgentReasoningEfforts('openai-chat-completions', 'gpt-4.1')).toEqual([]);
    expect(agentReasoningRequestFields('openai-responses', 'gpt-4.1', 'high')).toEqual({});
    expect(agentReasoningRequestFields('google-gemini', 'gemini-2.0-flash', 'high')).toEqual({});
  });

  it('limits Gemini 3 Pro to its supported levels', () => {
    expect(getAgentReasoningEfforts('google-gemini', 'gemini-3-pro-preview')).toEqual(['low', 'high']);
    expect(resolveAgentReasoningEffort('google-gemini', 'gemini-3-pro-preview', 'medium')).toBe('low');
    expect(agentReasoningRequestFields('google-gemini', 'gemini-3-pro-preview', 'high')).toEqual({ thinkingConfig: { thinkingLevel: 'HIGH', includeThoughts: true } });
  });

  it('uses protocol-appropriate reasoning parameters', () => {
    expect(agentReasoningRequestFields('openai-chat-completions', 'gpt-5.4', 'high')).toEqual({ reasoning_effort: 'high' });
    expect(agentReasoningRequestFields('openai-responses', 'gpt-5.4', 'medium')).toEqual({ reasoning: { effort: 'medium', summary: 'detailed' } });
    expect(agentReasoningRequestFields('anthropic-messages', 'claude-sonnet-4-6', 'low')).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'low' } });
    expect(agentReasoningRequestFields('anthropic-messages', 'claude-3-7-sonnet-latest', 'high')).toEqual({ thinking: { type: 'enabled', budget_tokens: 3072 } });
  });
});
