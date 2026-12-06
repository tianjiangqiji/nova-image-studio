import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TextModelConfig } from '@/lib/nova-models';

// 用队列模拟模型回复：每次 requestOnce 消耗一条，便于断言多步循环的行为。
const state = vi.hoisted(() => ({
  replies: [] as Array<Record<string, unknown>>,
  requests: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/nova-agent-protocol', () => ({
  buildNovaAgentRequestBody: (params: Record<string, unknown>) => {
    state.requests.push(params);
    return params;
  },
  getNovaAgentUsage: (payload: { usage?: unknown } | null) => payload?.usage ?? null,
  postNovaProxyText: async () => ({ ok: true, status: 200, text: async () => '' }),
  supportsReasoningSummary: () => false,
}));

vi.mock('@/lib/nova-agent-stream', () => ({
  readNovaAgentStream: async () => {
    const next = state.replies.shift();
    if (!next) throw new Error('没有排队的模型回复');
    return { text: '', reasoning: '', toolCalls: [], usage: null, finalPayload: null, ...next };
  },
}));

const { runDrawAgentTurn } = await import('@/lib/draw-agent/agent-loop');
const { createEmptyArtifact } = await import('@/lib/draw-agent/blank');

const model: TextModelConfig = {
  id: 'model-1',
  name: 'Test Model',
  protocol: 'openai-chat-completions',
  modelId: 'test-model',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test',
};

const BLACK_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" fill="#111111"/></svg>';

function toolCall(callId: string, name: string, args: Record<string, unknown>) {
  return { callId, name, argumentsJson: JSON.stringify(args) };
}

beforeEach(() => {
  state.replies.length = 0;
  state.requests.length = 0;
});

describe('runDrawAgentTurn', () => {
  it('emit_svg 更新画布，finish 结束本轮', async () => {
    state.replies.push(
      { text: '先铺底色', toolCalls: [toolCall('c1', 'emit_svg', { svg: BLACK_SVG, note: '底色' })], usage: { inputTokens: 900, outputTokens: 60 } },
      { text: '收尾', toolCalls: [toolCall('c2', 'finish', { message: '画好了' })], usage: { inputTokens: 1000, outputTokens: 20 } },
    );
    const events: string[] = [];
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('svg', 'static', { width: 512, height: 512 }),
      history: [],
      userText: '画一个黑底',
      onEvent: (event) => events.push(event.type),
    });

    expect(result.artifact.svg).toContain('<rect');
    expect(result.reason).toBe('done');
    expect(result.finishMessage).toBe('画好了');
    expect(result.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant', 'tool']);
    expect(result.messages[2]?.toolResults?.[0]?.ok).toBe(true);
    expect(result.usage?.inputTokens).toBe(1000);
    expect(events).toContain('artifact');
    expect(events).toContain('tool-result');
    const systemText = JSON.stringify(state.requests[0]?.messages);
    expect(systemText).toContain('512');
  });

  it('模型不调用工具时，从正文里兜底收下合法 SVG', async () => {
    state.replies.push({ text: '给你：\n```svg\n' + BLACK_SVG + '\n```', toolCalls: [] });
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('svg', 'static', { width: 512, height: 512 }),
      history: [],
      userText: '随便画',
    });
    expect(result.artifact.svg).toContain('<rect');
    expect(result.reason).toBe('done');
  });

  it('校验失败时保留旧画布，并把问题回传给模型', async () => {
    state.replies.push(
      { text: '试试', toolCalls: [toolCall('c1', 'emit_svg', { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><script>alert(1)</script></svg>' })], usage: { inputTokens: 100, outputTokens: 10 } },
      { text: '收到', toolCalls: [toolCall('c2', 'finish', { message: '结束' })] },
    );
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('svg', 'static', { width: 512, height: 512 }),
      history: [],
      userText: '画个东西',
    });
    expect(result.artifact.svg).toBe('');
    expect(result.messages[2]?.toolResults?.[0]?.ok).toBe(false);
    expect(result.finishMessage).toBe('结束');
  });

  it('步数用尽时返回 max-steps', async () => {
    for (let i = 0; i < 3; i += 1) {
      state.replies.push({ text: '继续画', toolCalls: [toolCall('c' + i, 'emit_svg', { svg: BLACK_SVG })] });
    }
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('svg', 'static', { width: 512, height: 512 }),
      history: [],
      userText: '画个黑底',
      maxSteps: 2,
    });
    expect(result.reason).toBe('max-steps');
    expect(state.requests).toHaveLength(2);
  });

  it('上下文超阈值后折叠早期消息，摘要留在历史最前面', async () => {
    const heavy = { inputTokens: 150_000, outputTokens: 40 };
    for (let i = 0; i < 3; i += 1) {
      state.replies.push({ text: '第 ' + i + ' 步', toolCalls: [toolCall('c' + i, 'emit_svg', { svg: BLACK_SVG })], usage: heavy });
    }
    state.replies.push({ text: '早前需求是画黑底，已完成底色。', toolCalls: [] });
    state.replies.push({ text: '完成', toolCalls: [toolCall('done', 'finish', { message: '好了' })] });

    const events: string[] = [];
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('svg', 'static', { width: 512, height: 512 }),
      history: [],
      userText: '画个黑底',
      onEvent: (event) => events.push(event.type),
    });

    expect(events).toContain('compaction');
    // requests[3] 是压缩请求本身，压缩后的那一轮请求在 requests[4]
    const afterCompaction = JSON.stringify(state.requests[4]?.messages);
    expect(afterCompaction).toContain('早前对话摘要');
    expect(result.finishMessage).toBe('好了');
  });

  it('像素模式按工具操作画布并保留调色板', async () => {
    state.replies.push(
      { text: '铺一块红', toolCalls: [toolCall('p1', 'pixel_draw', { ops: [{ op: 'rect', x: 0, y: 0, w: 8, h: 8, color: '#ff004d' }] })], usage: { inputTokens: 300, outputTokens: 15 } },
      { text: '完成', toolCalls: [toolCall('p2', 'finish', { message: '像素画好了' })] },
    );
    const result = await runDrawAgentTurn({
      model,
      artifact: createEmptyArtifact('pixel', 'static', { width: 32, height: 32 }),
      history: [],
      userText: '画个红方块',
    });
    expect(result.artifact.pixel.palette).toContain('#ff004d');
    expect(result.artifact.pixel.frames).toHaveLength(1);
    expect(result.finishMessage).toBe('像素画好了');
  });
});
