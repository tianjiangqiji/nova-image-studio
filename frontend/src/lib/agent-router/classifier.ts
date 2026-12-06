import { buildNovaAgentRequestBody, postNovaProxyText } from '@/lib/nova-agent-protocol';
import { extractTextOutput } from '@/lib/nova-proxy-text';
import type { TextModelConfig } from '@/lib/nova-models';
import { isAgentIntent, type AgentIntentContext, type AgentIntentResult } from './types';
import { detectDrawMode, detectDrawMotion, extractGalleryQuery } from './heuristics';
import type { AgentWorkbenchAction } from '@/lib/agent-workbench';
import { agentReasoningRequestFields } from '@/lib/agent-model-capabilities';

const CLASSIFIER_TIMEOUT_MS = 7000;

const SYSTEM_PROMPT = `你是 Nova Studio 的意图路由器。结合最近对话、当前作品、任务和用户输入选择当前要执行的能力，只输出 JSON。
可用意图：
- chat：普通问答、教程、能力询问、歧义需要澄清；不要因为提到了某种能力就执行任务
- image：用图像模型生成照片、海报、插画、产品图
- draw：用代码绘制 SVG 或像素画（含静态/动图）
- gif：用图像模型逐帧生成 GIF 动图
- reverse-prompt：从图片反推提示词
- prompt-gallery：查找、浏览提示词广场
- video：生成视频
- slice：图片切图、九宫格、拆图
- canvas：创建、打开或编辑画布
- assets：检索素材、保存素材或打开素材库
遵循否定和更正，摄影图的像素单位不是像素画。现有绘图的续改保留模式、尺寸和动画设置，除非用户明确更改。询问尚未完成的任务参数时可以返回相同能力，继续原任务时填写 resumeTaskId。仅使用上下文中存在的图片 ID、模型 ID 和任务 ID；不能确定来源时让工作台请求选择。
输出 intent、confidence (0-1)，其余为可选字段：prompt（工作台实际提示词，保留用户指定的内容）、drawMode (svg|pixel)、drawMotion (static|animated)、canvas ({width,height})、newCanvas (boolean)、query（检索词）、target（用户明确指定的资源名称或ID）、action (search|save|open|create|import|split|reconstruct)、parameters（标量字段对象）、imageIds（实际需要使用的图片 ID）、resumeTaskId（仅当用户要继续已存在的任务时）。
GIF parameters 可包含 model（已配置图像模型ID）、nativeGif、loop、closedLoop、gifFrameCount、gifFrameDurationMs、frameDelayMs、loopCount、framePadding。反推参数为 mode（style-extract 或 replicate）。视频 parameters 可包含 pluginId、model、schema 中明确的字段值。素材库保存文本时，parameters.content 为实际要保存的文本。只在有明确证据时填写，其余由工作台处理。`;

export function parseIntentJson(raw: string): Omit<AgentIntentResult, 'source' | 'prompt'> & { prompt?: string } | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
    const intent = parsed.intent;
    if (!isAgentIntent(intent)) return null;
    const confidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
      ? Math.min(1, Math.max(0, parsed.confidence))
      : 0.75;
    const canvas = parsed.canvas;
    const validCanvas = canvas && typeof canvas === 'object' && 'width' in canvas && 'height' in canvas
      && typeof canvas.width === 'number' && typeof canvas.height === 'number'
      && Number.isInteger(canvas.width) && Number.isInteger(canvas.height);
    const actions: AgentWorkbenchAction[] = ['search', 'save', 'open', 'create', 'import', 'split', 'reconstruct'];
    const result: NonNullable<ReturnType<typeof parseIntentJson>> = {
      intent,
      confidence,
      drawMode: parsed.drawMode === 'pixel' || parsed.drawMode === 'svg' ? parsed.drawMode : undefined,
      drawMotion: parsed.drawMotion === 'animated' || parsed.drawMotion === 'static' ? parsed.drawMotion : undefined,
      query: typeof parsed.query === 'string' ? parsed.query.trim() : undefined,
    };
    if (validCanvas) result.canvas = { width: canvas.width as number, height: canvas.height as number };
    if (typeof parsed.newCanvas === 'boolean') result.newCanvas = parsed.newCanvas;
    if (typeof parsed.prompt === 'string' && parsed.prompt.trim()) result.prompt = parsed.prompt.trim();
    if (typeof parsed.target === 'string' && parsed.target.trim()) result.target = parsed.target.trim();
    if (typeof parsed.resumeTaskId === 'string') result.resumeTaskId = parsed.resumeTaskId;
    if (Array.isArray(parsed.imageIds)) result.imageIds = [...new Set(parsed.imageIds.filter((id): id is string => typeof id === 'string'))];
    if (typeof parsed.action === 'string' && actions.some(action => action === parsed.action)) result.action = parsed.action as AgentWorkbenchAction;
    if (parsed.parameters && typeof parsed.parameters === 'object' && !Array.isArray(parsed.parameters)) {
      result.parameters = Object.fromEntries(Object.entries(parsed.parameters).filter((entry): entry is [string, string | number | boolean] => (
        typeof entry[1] === 'string' || typeof entry[1] === 'boolean' || (typeof entry[1] === 'number' && Number.isFinite(entry[1]))
      )));
    }
    return result;
  } catch {
    return null;
  }
}

export async function classifyIntentWithModel(
  model: Pick<TextModelConfig, 'protocol' | 'modelId' | 'apiKey' | 'baseUrl' | 'reasoningEfforts'>,
  text: string,
  context: AgentIntentContext = {},
  signal?: AbortSignal,
): Promise<AgentIntentResult | null> {
  const prompt = text.trim();
  if (signal?.aborted) throw signal.reason;
  if (!prompt) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLASSIFIER_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const body = buildNovaAgentRequestBody({
      protocol: model.protocol,
      model: model.modelId,
      stream: false,
      maxOutputTokens: 1024,
      messages: [
        { role: 'system', content: [{ type: 'text', text: SYSTEM_PROMPT }] },
        { role: 'user', content: [{ type: 'text', text: JSON.stringify({ context, request: prompt.slice(0, 16000) }) }] },
      ],
    });
    const reasoning = agentReasoningRequestFields(model.protocol, model.modelId, 'low', false, model.reasoningEfforts);
    if (model.protocol === 'google-gemini') {
      body.generationConfig = { maxOutputTokens: 1024, ...reasoning };
    } else if (model.protocol !== 'anthropic-messages') {
      Object.assign(body, reasoning);
    }
    const response = await postNovaProxyText({
      protocol: model.protocol,
      baseUrl: model.baseUrl,
      apiKey: model.apiKey,
      model: model.modelId,
      stream: false,
      requestBody: body,
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data: unknown = await response.json();
    const parsed = parseIntentJson(extractTextOutput(model.protocol, data));
    if (!parsed) return null;
    const result: AgentIntentResult = { ...parsed, source: 'model', prompt: parsed.prompt || prompt };
    if (result.resumeTaskId !== context.currentTask?.id || result.intent !== context.currentTask?.intent) delete result.resumeTaskId;
    if (result.imageIds) result.imageIds = result.imageIds.filter(id => context.images?.some(image => image.imgId === id));
    if (parsed.intent === 'draw') {
      result.drawMode = parsed.drawMode || context.drawArtifact?.mode || detectDrawMode(prompt);
      result.drawMotion = parsed.drawMotion || context.drawArtifact?.motion || detectDrawMotion(prompt);
    }
    if (parsed.intent === 'prompt-gallery') {
      result.query = parsed.query ?? extractGalleryQuery(prompt);
    }
    return result;
  } catch {
    if (signal?.aborted) throw signal.reason;
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
