import { describe, expect, it } from 'vitest';
import { formatPromptGalleryRecommendations, scoreSimilarPromptsLocal } from '@/lib/prompt-gallery-similarity';
import { prepareChatContext } from '@/lib/agent-router/turn';
import type { AgentMessage } from '@/lib/agent-chat-config';

describe('Agent prompt gallery recommendations', () => {
  it('searches beyond the first 60 prompts and accepts fewer than three matches', () => {
    const unrelated = Array.from({ length: 100 }, (_, i) => ({ uniqueKey: String(i), title: 'Landscape', content: 'Mountain' }));
    const candidates = [...unrelated, { uniqueKey: 'matching', title: '赛博朋克海报', content: '夜景', tags: ['霓虹灯'] }];
    expect(scoreSimilarPromptsLocal('赛博朋克风格', candidates)).toEqual(['matching']);
    expect(scoreSimilarPromptsLocal('霓虹灯', candidates)).toEqual(['matching']);
    expect(scoreSimilarPromptsLocal('unknown', candidates)).toEqual([]);
  });

  it('puts full multiline results in the active chat context', () => {
    const content = 'Detailed prompt '.repeat(100) + '\nFinal instruction';
    const result = formatPromptGalleryRecommendations([{ title: 'Selected', content }], 'test');
    const messages: AgentMessage[] = [
      { id: 'old', role: 'user', text: 'old', createdAt: 1 },
      { id: 'divider', role: 'context-divider', text: '', createdAt: 2 },
      { id: 'task', role: 'assistant', text: 'search', createdAt: 3, workbench: { id: 'work', intent: 'prompt-gallery', prompt: 'test', imageIds: [], status: 'completed', result } },
    ];
    const active = prepareChatContext(messages, []);
    expect(active.history).toHaveLength(1);
    expect(active.history[0].text).toContain(content);
  });
});
