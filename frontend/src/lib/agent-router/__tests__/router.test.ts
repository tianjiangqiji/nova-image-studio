import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseIntentJson } from '../classifier';
import { classifyIntentHeuristic, detectDrawMode, detectDrawMotion, extractGalleryQuery } from '../heuristics';
import { routeAgentIntent } from '../index';
import { createAgentWorkbenchTask } from '../turn';

describe('agent-router heuristics', () => {
  it('routes pixel requests to draw with pixel mode and animation', () => {
    const result = classifyIntentHeuristic('画一个像素小恐龙，做成动图');
    expect(result.intent).toBe('draw');
    expect(result.drawMode).toBe('pixel');
    expect(result.drawMotion).toBe('animated');
  });

  it('routes vector icon requests to svg static drawing', () => {
    const result = classifyIntentHeuristic('画一个齿轮图标');
    expect(result.intent).toBe('draw');
    expect(result.drawMode).toBe('svg');
    expect(result.drawMotion).toBe('static');
  });

  it('routes gif animation requests to a gif task', () => {
    const result = classifyIntentHeuristic('帮我做一张 GIF 动图');
    expect(result.intent).toBe('gif');
  });

  it('extracts a gallery query and routes to gallery search', () => {
    expect(extractGalleryQuery('去提示词广场找赛博朋克风格海报')).toBe('赛博朋克风格海报');
    const result = classifyIntentHeuristic('去提示词广场找赛博朋克风格海报');
    expect(result.intent).toBe('prompt-gallery');
    expect(result.query).toBe('赛博朋克风格海报');
  });

  it('routes reverse prompt, slice, video, assets and image intents', () => {
    expect(classifyIntentHeuristic('把这张图反推成提示词').intent).toBe('reverse-prompt');
    expect(classifyIntentHeuristic('把这张图切成九宫格').intent).toBe('slice');
    expect(classifyIntentHeuristic('帮我生成视频').intent).toBe('video');
    expect(classifyIntentHeuristic('打开素材库').intent).toBe('assets');
    expect(classifyIntentHeuristic('帮我生成一张赛博朋克海报').intent).toBe('image');
  });

  it('falls back to chat with low confidence when nothing matches', () => {
    const result = classifyIntentHeuristic('你好');
    expect(result.intent).toBe('chat');
    expect(result.confidence).toBeLessThan(0.7);
  });

  it('detects draw mode and motion independently', () => {
    expect(detectDrawMode('pixel art sprite')).toBe('pixel');
    expect(detectDrawMode('svg logo')).toBe('svg');
    expect(detectDrawMotion('让这个图标旋转')).toBe('animated');
    expect(detectDrawMotion('画个静态图标')).toBe('static');
  });

  it('returns heuristic results without calling a model', async () => {
    const result = await routeAgentIntent('画一个像素小恐龙');
    expect(result.intent).toBe('draw');
    expect(result.source).toBe('heuristic');
  });
});

describe('agent-router classifier json', () => {
  it('parses fenced json and clamps confidence', () => {
    const parsed = parseIntentJson('结果如下：\n\u0060\u0060\u0060json\n{"intent":"draw","confidence":1.4,"drawMode":"pixel","drawMotion":"animated"}\n\u0060\u0060\u0060');
    expect(parsed).toEqual({ intent: 'draw', confidence: 1, drawMode: 'pixel', drawMotion: 'animated', query: undefined });
  });

  it('drops unknown fields and defaults confidence', () => {
    const parsed = parseIntentJson('{"intent":"gif","drawMode":"3d","query":"  "}');
    expect(parsed).toEqual({ intent: 'gif', confidence: 0.75, drawMode: undefined, drawMotion: undefined, query: '' });
  });

  it('returns null for invalid intents or malformed json', () => {
    expect(parseIntentJson('{"intent":"paint"}')).toBeNull();
    expect(parseIntentJson('not json at all')).toBeNull();
  });
});

describe('agent-router regressions', () => {
  it.each([
    ['找国风插画提示词', 'prompt-gallery'],
    ['用可灵生成一段海边日落视频', 'video'],
    ['如何生成视频？', 'chat'],
    ['生成一张 1024 像素的摄影照片', 'image'],
    ['这次不要做 GIF，只生成一张猫咪照片', 'image'],
  ])('routes %s to %s', (request, intent) => {
    expect(classifyIntentHeuristic(request).intent).toBe(intent);
  });

  it('extracts the complete search prefix and canvas dimensions', () => {
    expect(extractGalleryQuery('搜索提示词 国风插画')).toBe('国风插画');
    expect(extractGalleryQuery('找国风插画提示词')).toBe('国风插画');
    expect(classifyIntentHeuristic('画一张 1024×768 SVG').canvas).toEqual({ width: 1024, height: 768 });
  });

  it('keeps the drawing mode and motion on follow-up', () => {
    expect(classifyIntentHeuristic('让它做成动图', { drawArtifact: { mode: 'svg', motion: 'static' } })).toMatchObject({
      intent: 'draw', drawMode: 'svg', drawMotion: 'animated',
    });
    expect(classifyIntentHeuristic('继续', { drawArtifact: { mode: 'pixel', motion: 'animated' } })).toMatchObject({
      intent: 'draw', drawMode: 'pixel', drawMotion: 'animated',
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('uses the configured model and context for even strong lexical matches', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '{"intent":"chat","confidence":0.99}' } }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const result = await routeAgentIntent('如何生成视频？', {
      model: { protocol: 'openai-chat-completions', modelId: 'selected', apiKey: 'fixture', baseUrl: 'https://example.com' },
      context: { history: [{ role: 'assistant', text: '我可以介绍视频生成。' }] },
    });
    expect(result).toMatchObject({ intent: 'chat', source: 'model' });
    const payload = JSON.parse(fetch.mock.calls[0][1].body);
    expect(payload.model).toBe('selected');
    expect(JSON.stringify(payload)).toContain('我可以介绍视频生成。');
  });

  it('respects the intent recognition toggle', async () => {
    expect((await routeAgentIntent('画一个像素小恐龙', { enabled: false })).intent).toBe('chat');
  });

  it('uses the selected subset when the user names one of several attached images', () => {
    const task = createAgentWorkbenchTask({ intent: 'reverse-prompt', source: 'model', confidence: 1, prompt: '第二张', imageIds: ['img_2'] }, 'task', ['img_1', 'img_2'], ['img_1', 'img_2']);
    expect(task?.imageIds).toEqual(['img_2']);
  });
});
