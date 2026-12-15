import { describe, expect, it } from 'vitest';
import { buildSimpleProxyTextRequestBody } from '@/lib/nova-proxy-text';
import { buildNovaAgentRequestBody } from '@/lib/nova-agent-protocol';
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

  it('gives DeepSeek models low/medium/high/max reasoning levels', () => {
    expect(getAgentReasoningEfforts('openai-chat-completions', 'deepseek-v4.1-flash')).toEqual(['low', 'medium', 'high', 'max']);
    expect(getAgentReasoningEfforts('openai-chat-completions', 'deepseek-v4-pro')).toEqual(['low', 'medium', 'high', 'max']);
    expect(agentReasoningRequestFields('openai-chat-completions', 'deepseek-v4.1-flash', 'max')).toEqual({ reasoning_effort: 'max' });
    expect(agentReasoningRequestFields('openai-chat-completions', 'deepseek-v4.1-flash', 'xhigh')).toEqual({ reasoning_effort: 'low' });
  });
});


describe('Text request builders', () => {
  it('preserves explicitly configured high reasoning levels across both builders', () => {
    const parts = [{ type: 'text' as const, text: 'hello' }];
    for (const protocol of ['openai-chat-completions', 'openai-responses'] as const) {
      const simple = buildSimpleProxyTextRequestBody(protocol, 'custom', parts, { reasoningEffort: 'xhigh', reasoningEfforts: ['xhigh', 'max'] });
      const agent = buildNovaAgentRequestBody({ protocol, model: 'custom', stream: true, messages: [{ role: 'user', content: parts }], effort: 'max', reasoningEfforts: ['xhigh', 'max'] });
      expect(simple).toMatchObject(protocol === 'openai-responses' ? { reasoning: { effort: 'xhigh' } } : { reasoning_effort: 'xhigh' });
      expect(agent).toMatchObject(protocol === 'openai-responses' ? { reasoning: { effort: 'max' } } : { reasoning_effort: 'max' });
    }
  });

  it('uses model-specific reasoning fields and omits them when disabled', () => {
    const parts = [{ type: 'text' as const, text: 'hello' }];
    expect(buildSimpleProxyTextRequestBody('anthropic-messages', 'claude-sonnet-4-6', parts, { reasoningEffort: 'high' })).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'high' } });
    expect(buildSimpleProxyTextRequestBody('google-gemini', 'gemini-3-pro-preview', parts, { reasoningEffort: 'high' })).toMatchObject({ generationConfig: { thinkingConfig: { thinkingLevel: 'HIGH' } } });
    const disabled = buildNovaAgentRequestBody({ protocol: 'google-gemini', model: 'gemini-3-pro-preview', stream: true, messages: [{ role: 'user', content: parts }], effort: 'high', reasoningEfforts: [] });
    expect(disabled.generationConfig).not.toHaveProperty('thinkingConfig');
  });
});
