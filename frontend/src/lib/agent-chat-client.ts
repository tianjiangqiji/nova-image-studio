// Agent 模式的浏览器直连客户端
// 文本对话与视觉描述统一通过 /api/nova/proxy/text，按文本协议动态转发。

import {
  AGENT_TEXT_MODEL_FALLBACK,
  getAgentSystemInstructions,
  getAgentCdpSystemSuffix,
  getAgentImageDescribePrompt,
  buildAgentVideoUnderstandingPrompt,
  PROPOSE_IMAGE_ACTION_TOOL,
  extractProductLinks,
  normalizeProductKey,
  type AgentMessage,
  type AgentProposal,
  type AgentActionType,
} from '@/lib/agent-chat-config';
import { getLocale, t } from '@/lib/i18n';
import { AGENT_CDP_TOOLS, isAgentCdpTool, normalizeCdpToolName } from '@/lib/agent-cdp-tools';
import {
  normalizeBanana3Feature,
  normalizeGptImageBackground,
  normalizeGptImageQuality,
  normalizeGptImageStyle,
  type AgentModelCatalogEntry,
} from '@/lib/model-capabilities';
import {
  buildSimpleProxyTextRequestBody,
  extractTextOutput,
  type TextContentPart,
} from '@/lib/nova-proxy-text';
import type { TextProviderProtocol } from '@/lib/nova-text-protocol';
import type { NovaAgentToolDef } from '@/lib/nova-agent-protocol';
import { readSseStream } from '@/lib/sse-stream-parser';
import { AGENT_CONTEXT_HARD_TOKENS, AGENT_CONTEXT_TARGET_TOKENS, estimateAgentTokens, fitAgentHistoryToBudget } from '@/lib/agent-context-budget';
import { agentReasoningRequestFields, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';

const AGENT_GPT_REQUEST_MAX_ATTEMPTS = 3;
const AGENT_CHAT_ATTEMPT_TIMEOUT_MS = 45_000;
const AGENT_IMAGE_DESCRIBE_ATTEMPT_TIMEOUT_MS = 20_000;
const AGENT_VIDEO_UPLOAD_ATTEMPT_TIMEOUT_MS = 10 * 60_000;
const AGENT_VIDEO_DESCRIBE_ATTEMPT_TIMEOUT_MS = 8 * 60_000;

/** 下发给模型的消息文本：附带视频理解隐藏上下文（界面聊天气泡不显示）。 */
function getAgentModelMessageText(message: AgentMessage): string {
  const videoContext = message.videoContext?.trim();
  if (!videoContext) return message.text;
  return `${message.text}\n\n${videoContext}`;
}

class AgentRequestTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(t('agent.errors.requestTimeout', { seconds: Math.round(timeoutMs / 1000) }));
    this.name = 'AgentRequestTimeoutError';
  }
}

export interface AgentCatalogEntry {
  imgId: string;
  description: string;
  /** 商品作用域；同一提案只能引用同一 productKey 的图片 */
  productKey?: string;
  productName?: string;
}

export type { AgentReasoningEffort } from '@/lib/agent-model-capabilities';

export interface StreamAgentInput {
  apiKey: string;
  model: string;
  protocol: TextProviderProtocol;
  history: AgentMessage[];
  catalog: AgentCatalogEntry[];
  modelCatalog: AgentModelCatalogEntry[];
  webSearch?: boolean;
  /** 开启后向模型声明浏览器 CDP 工具，并在本轮对话中执行工具循环 */
  cdp?: boolean;
  /** CDP 工具执行器（一般由 useAgentChat 注入，负责把抓到的图片登记进图片目录） */
  cdpExecutor?: (name: string, args: Record<string, unknown>, onProgress?: (text: string) => void) => Promise<string>;
  /** 额外工具定义（绘图等能力），与内置工具合并声明给模型 */
  extraTools?: NovaAgentToolDef[];
  /** 额外工具执行器；返回给模型看的结果文本 */
  executeTool?: (call: { id: string; name: string; arguments: Record<string, unknown> }) => Promise<string | { output: string; stop: boolean; text?: string }> | string | { output: string; stop: boolean; text?: string };
  /** 额外系统提示（如绘图规则），追加在内置指令之后 */
  instructionsAppend?: string;
  /** 隐藏内置生图提案工具（绘图等独占能力轮次） */
  disableProposalTool?: boolean;
  /** 思考程度；各协议映射到自己的推理参数 */
  reasoningEffort?: AgentReasoningEffort;
  reasoningEfforts?: readonly AgentReasoningEffort[];
  /** 工具循环上限；默认沿用 CDP 的 12 轮 */
  maxToolRounds?: number;
}

export interface AgentRequestSnapshot {
  model: string;
  protocol: TextProviderProtocol;
  instructions: string;
  body: string;
  tokens: number;
}

export interface StreamAgentCallbacks {
  onRequest?(snapshot: AgentRequestSnapshot): void;
  onDelta(token: string): void;
  onReasoning(token: string): void;
  /** 第三个参数为同轮解析出的全部提案；旧调用方只消费前两个参数即可。 */
  onDone(fullText: string, proposal: AgentProposal | null, proposals?: AgentProposal[]): void;
  onRetry?(attempt: number, maxAttempts: number, err: Error): void;
  onResetAttempt?(): void;
  onError(err: Error): void;
  /** 工具循环中每次执行浏览器工具时回调，用于在思考流中展示 */
  onToolActivity?(text: string): void;
  /** 工具参数流式增量，用于边生成边预览 */
  onToolArgsDelta?(call: { id: string; name: string; arguments: string }): void;
}

export interface StreamAgentHandle {
  abort(): void;
  promise: Promise<void>;
}

/** 供 UI（右上角上下文查看）复用：完整拼出当前会下发给模型的系统指令 */
export function buildAgentSystemInstructions(catalog: AgentCatalogEntry[], modelCatalog: AgentModelCatalogEntry[], cdpEnabled = false): string {
  const locale = getLocale();
  const isEn = locale === 'en';
  let instructions = getAgentSystemInstructions(locale);

  if (modelCatalog.length > 0) {
    const modelLines = modelCatalog
      .map(m => isEn
        ? `- id: ${m.id}, name: "${m.name}", maxResolution: ${m.maxOutputSize}`
        : `- id: ${m.id}, 名称: "${m.name}", 最大分辨率: ${m.maxOutputSize}`)
      .join('\n');
    instructions += isEn
      ? `\n\nAvailable Image Models:\n${modelLines}`
      : `\n\n当前可用图像模型：\n${modelLines}`;
  } else {
    instructions += isEn
      ? '\n\nAvailable Image Models: (none — please configure in Settings)'
      : '\n\n当前可用图像模型：（空，请在设置中配置）';
  }

  if (catalog.length === 0) {
    instructions += isEn
      ? '\n\nCurrent Available Image Catalog: (empty — no images yet)'
      : '\n\n当前可用图片目录：（空，还没有任何图片）';
  } else {
    const lines = catalog.map(entry => {
      const productLabel = entry.productName || entry.productKey;
      const scope = productLabel
        ? isEn
          ? ` | product: ${productLabel}${entry.productKey && entry.productKey !== productLabel ? ` (${entry.productKey})` : ''}`
          : `｜所属商品：${productLabel}${entry.productKey && entry.productKey !== productLabel ? `（${entry.productKey}）` : ''}`
        : '';
      return `[${entry.imgId}] ${entry.description}${scope}`;
    }).join('\n');
    instructions += isEn
      ? `\n\nCurrent Available Image Catalog:\n${lines}`
      : `\n\n当前可用图片目录：\n${lines}`;
  }

  if (cdpEnabled) {
    instructions += getAgentCdpSystemSuffix(locale);
  }

  return instructions;
}

function buildInputMessages(history: AgentMessage[]) {
  return history
    .map(message => ({ message, text: getAgentModelMessageText(message) }))
    .filter(({ message, text }) => message.role !== 'system-note' && message.role !== 'context-divider' && text.trim().length > 0)
    .map(({ message, text }) => (
      message.role === 'user'
        ? { role: 'user' as const, content: [{ type: 'input_text' as const, text }] }
        : { role: 'assistant' as const, content: [{ type: 'output_text' as const, text }] }
    ));
}

function buildChatMessages(history: AgentMessage[], instructions: string) {
  return [
    { role: 'system' as const, content: instructions },
    ...history
      .map(message => ({ message, text: getAgentModelMessageText(message) }))
      .filter(({ message, text }) => message.role !== 'system-note' && message.role !== 'context-divider' && text.trim().length > 0)
      .map(({ message, text }) => ({
        role: message.role === 'user' ? 'user' as const : 'assistant' as const,
        content: text,
      })),
  ];
}

function buildAnthropicMessages(history: AgentMessage[]) {
  return history
    .map(message => ({ message, text: getAgentModelMessageText(message) }))
    .filter(({ message, text }) => message.role !== 'system-note' && message.role !== 'context-divider' && text.trim().length > 0)
    .map(({ message, text }) => ({
      role: message.role === 'user' ? 'user' as const : 'assistant' as const,
      content: [{ type: 'text' as const, text }],
    }));
}

function buildGeminiContents(history: AgentMessage[], instructions: string) {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [
    { role: 'user', parts: [{ text: instructions }] },
  ];
  for (const message of history) {
    const text = getAgentModelMessageText(message);
    if (message.role === 'system-note' || message.role === 'context-divider' || text.trim().length === 0) continue;
    contents.push({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text }],
    });
  }
  return contents;
}

interface ResponsesEventEnvelope {
  type?: string;
  delta?: string;
  text?: string;
  arguments?: string;
  output_index?: number;
  item_id?: string;
  item?: { type?: string; id?: string; call_id?: string; name?: string; arguments?: string };
  response?: {
    output_text?: string;
    output?: Array<{ type?: string; id?: string; call_id?: string; name?: string; arguments?: string }>;
  };
  error?: { message?: string };
  message?: string;
}

interface ChatCompletionsEventEnvelope {
  choices?: Array<{
    delta?: {
      content?: string | Array<{ type?: string; text?: string }>;
      reasoning_content?: string;
      reasoning?: string;
      reasoning_text?: string;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
      reasoning_content?: string;
      reasoning?: string;
      reasoning_text?: string;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  error?: { message?: string };
  message?: string;
}

interface MessagesEventEnvelope {
  type?: string;
  index?: number;
  content_block?: {
    type?: string;
    id?: string;
    name?: string;
    text?: string;
    input?: unknown;
  };
  delta?: {
    text?: string;
    type?: string;
    thinking?: string;
    partial_json?: string;
  };
  error?: { message?: string };
  message?: { content?: Array<{ type?: string; id?: string; name?: string; text?: string; input?: unknown }> };
}

function normalizeAction(value: unknown): AgentActionType {
  return value === 'edit' ? 'edit' : 'generate';
}

const AGENT_MAX_PARALLEL_COUNT = 8;
const AGENT_RATIO_WORD_MAP: Record<string, string> = {
  正方形: '1:1',
  // 方向词映射必须与 system 指令（agent-chat-config.ts）一致：横屏=16:9、竖屏=9:16，
  // 否则模型按指令填 16:9/9:16 而兜底找 4:3/3:4，会重复补提案。
  竖版: '9:16',
  竖屏: '9:16',
  横版: '16:9',
  横屏: '16:9',
};

function canonicalizeAspectRatio(raw?: string): string | undefined {
  const value = (raw || '').trim().replace(/：/g, ':');
  if (!value) return undefined;
  return AGENT_RATIO_WORD_MAP[value] || value;
}

function clampParallelCount(count: number): number {
  return Math.min(AGENT_MAX_PARALLEL_COUNT, Math.max(1, Math.floor(count)));
}

function parseProposalArguments(raw: string): AgentProposal | null {
  if (!raw || raw.trim().length === 0) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const action = normalizeAction(parsed.action);
    const prompt = typeof parsed.prompt === 'string' ? parsed.prompt : '';
    const reason = typeof parsed.reason === 'string' ? parsed.reason : '';
    const ids = Array.isArray(parsed.referenced_image_ids)
      ? parsed.referenced_image_ids.filter((id): id is string => typeof id === 'string')
      : [];
    const banana3Feature = normalizeBanana3Feature(typeof parsed.banana3_feature === 'string' ? parsed.banana3_feature : undefined);
    const gptImageOutputFormat = parsed.output_format === 'svg' ? 'svg' : 'png';
    if (prompt.trim().length === 0 && !(banana3Feature === 'upscale' && ids.length > 0)) return null;

    const requestedAspectRatio = typeof parsed.requested_aspect_ratio === 'string' && parsed.requested_aspect_ratio.trim().length > 0
      ? canonicalizeAspectRatio(parsed.requested_aspect_ratio)
      : undefined;
    const suggestedAspectRatio = typeof parsed.suggested_aspect_ratio === 'string' && parsed.suggested_aspect_ratio.trim().length > 0
      ? parsed.suggested_aspect_ratio.trim()
      : undefined;
    const requestedOutputSize = typeof parsed.requested_output_size === 'string' && parsed.requested_output_size.trim().length > 0
      ? parsed.requested_output_size.trim()
      : undefined;
    const temperature = typeof parsed.temperature === 'number' && Number.isFinite(parsed.temperature)
      ? parsed.temperature
      : undefined;
    const parallelCount = typeof parsed.parallel_count === 'number' && Number.isFinite(parsed.parallel_count)
      ? parsed.parallel_count
      : undefined;
    const gptImageQuality = normalizeGptImageQuality(typeof parsed.gpt_image_quality === 'string' ? parsed.gpt_image_quality : undefined);
    const gptImageStyle = normalizeGptImageStyle(typeof parsed.gpt_image_style === 'string' ? parsed.gpt_image_style : undefined);
    const gptImageBackground = normalizeGptImageBackground(typeof parsed.gpt_image_background === 'string' ? parsed.gpt_image_background : undefined);
    const requestedModelId = typeof parsed.requested_model_id === 'string' && parsed.requested_model_id.trim().length > 0
      ? parsed.requested_model_id.trim()
      : undefined;
    const productKeyValue = typeof parsed.product_key === 'string'
      ? parsed.product_key
      : typeof parsed.productKey === 'string'
        ? parsed.productKey
        : undefined;
    const productKey = productKeyValue?.trim() || undefined;
    const productNameValue = typeof parsed.product_name === 'string'
      ? parsed.product_name
      : typeof parsed.productName === 'string'
        ? parsed.productName
        : undefined;
    const productName = productNameValue?.trim() || undefined;

    return {
      action,
      prompt: banana3Feature === 'upscale' ? '' : prompt,
      reason,
      referencedImageIds: ids,
      productKey,
      productName,
      requestedAspectRatio,
      suggestedAspectRatio,
      requestedOutputSize,
      temperature,
      parallelCount,
      gptImageQuality,
      gptImageStyle,
      gptImageBackground,
      gptImageOutputFormat,
      banana3Feature,
      requestedModelId,
    };
  } catch {
    return null;
  }
}

export function streamAgentChat(
  input: StreamAgentInput,
  callbacks: StreamAgentCallbacks,
  baseUrl: string = '',
): StreamAgentHandle {
  const controller = new AbortController();

  const promise = (async () => {
    try {
      await runAgentStream(baseUrl, input, callbacks, controller.signal);
    } catch (err) {
      if (controller.signal.aborted) return;
      callbacks.onError(normalizeStreamError(err));
    }
  })();

  return {
    abort: () => controller.abort(),
    promise,
  };
}

// ===== 多轮工具循环 =====

/** 单次对话中 CDP 工具循环的最大轮数（每轮 = 一次流式请求 + 若干工具执行）。
 * N 个商品的最短路径约 2N 轮（开页+提炼），5 个链接要 10 轮，留余量到 12。 */
const AGENT_CDP_MAX_TOOL_ROUNDS = 12;

interface CapturedToolCall {
  id: string;
  name: string;
  arguments: string;
}

interface RoundResult {
  text: string;
  toolCalls: CapturedToolCall[];
}

/** 协议原生的可变会话状态：每轮工具调用结束后按协议格式回灌 */
type ConversationState =
  | { kind: 'chat'; messages: Array<Record<string, unknown>> }
  | { kind: 'anthropic'; messages: Array<Record<string, unknown>> }
  | { kind: 'gemini'; contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> }
  | { kind: 'responses'; input: Array<Record<string, unknown>> };

function initConversationState(
  protocol: TextProviderProtocol,
  history: AgentMessage[],
  instructions: string,
): ConversationState {
  if (protocol === 'openai-chat-completions') {
    return { kind: 'chat', messages: buildChatMessages(history, instructions) as unknown as Array<Record<string, unknown>> };
  }
  if (protocol === 'anthropic-messages') {
    return { kind: 'anthropic', messages: buildAnthropicMessages(history) as unknown as Array<Record<string, unknown>> };
  }
  if (protocol === 'google-gemini') {
    return { kind: 'gemini', contents: buildGeminiContents(history, instructions) };
  }
  return { kind: 'responses', input: buildInputMessages(history) as unknown as Array<Record<string, unknown>> };
}

function safeParseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** 把本轮的助手工具调用与工具结果按协议原生格式追加进会话状态 */
function appendToolExchange(
  conversation: ConversationState,
  exchanges: Array<{ call: CapturedToolCall; result: string }>,
  roundText: string,
): void {
  // 统一补齐缺失的调用 id（gemini 无 id 概念，仅其他协议用到）
  const normalized = exchanges.map(({ call, result }, i) => ({
    id: call.id || `nova_call_${Date.now()}_${i}`,
    name: call.name,
    arguments: call.arguments || '{}',
    result,
  }));

  if (conversation.kind === 'chat') {
    conversation.messages.push({
      role: 'assistant',
      content: roundText || null,
      tool_calls: normalized.map(call => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      })),
    });
    for (const call of normalized) {
      conversation.messages.push({ role: 'tool', tool_call_id: call.id, content: call.result });
    }
    return;
  }

  if (conversation.kind === 'anthropic') {
    const assistantContent: Array<Record<string, unknown>> = [];
    if (roundText) assistantContent.push({ type: 'text', text: roundText });
    for (const call of normalized) {
      assistantContent.push({ type: 'tool_use', id: call.id, name: call.name, input: safeParseJsonObject(call.arguments) });
    }
    conversation.messages.push({ role: 'assistant', content: assistantContent });
    conversation.messages.push({
      role: 'user',
      content: normalized.map(call => ({ type: 'tool_result', tool_use_id: call.id, content: call.result })),
    });
    return;
  }

  if (conversation.kind === 'gemini') {
    const modelParts: Array<Record<string, unknown>> = [];
    if (roundText) modelParts.push({ text: roundText });
    for (const call of normalized) {
      modelParts.push({ functionCall: { name: call.name, args: safeParseJsonObject(call.arguments) } });
    }
    conversation.contents.push({ role: 'model', parts: modelParts });
    conversation.contents.push({
      role: 'user',
      parts: normalized.map(call => ({ functionResponse: { name: call.name, response: { result: call.result } } })),
    });
    return;
  }

  if (roundText) {
    conversation.input.push({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: roundText }] });
  }
  for (const call of normalized) {
    conversation.input.push({ type: 'function_call', call_id: call.id, name: call.name, arguments: call.arguments });
  }
  for (const call of normalized) {
    conversation.input.push({ type: 'function_call_output', call_id: call.id, output: call.result });
  }
}

async function executeCdpCall(
  executor: NonNullable<StreamAgentInput['cdpExecutor']>,
  call: CapturedToolCall,
  onProgress?: (text: string) => void,
): Promise<string> {
  // safeParseJsonObject 对非法 JSON 兜底返回 {}，工具自己会报「参数错误：缺少 xx」
  const args = safeParseJsonObject(call.arguments);
  try {
    return await executor(call.name, args, onProgress);
  } catch (err) {
    return t('agent.errors.toolExecFailed', {
      name: call.name,
      msg: err instanceof Error ? err.message : String(err),
    });
  }
}

async function executeExtraTool(
  executor: NonNullable<StreamAgentInput['executeTool']>,
  call: CapturedToolCall,
): Promise<string | { output: string; stop: boolean; text?: string }> {
  const args = safeParseJsonObject(call.arguments);
  try {
    return await executor({ id: call.id, name: call.name, arguments: args });
  } catch (err) {
    return t('agent.errors.toolExecFailed', {
      name: call.name,
      msg: err instanceof Error ? err.message : String(err),
    });
  }
}

async function runAgentStream(
  baseUrl: string,
  input: StreamAgentInput,
  callbacks: StreamAgentCallbacks,
  signal: AbortSignal,
): Promise<void> {
  const cdpEnabled = Boolean(input.cdp && input.cdpExecutor);
  const instructions = buildAgentSystemInstructions(input.catalog, input.modelCatalog, cdpEnabled)
    + (input.disableProposalTool
      ? '\n\n本轮是绘图任务：忽略上面的生图/提案流程，不要调用 propose_image_action。直接使用当前提供的绘图工具完成画布，交付后调用 finish。'
      : '')
    + (input.instructionsAppend ? `\n\n${input.instructionsAppend}` : '');
  const toolRounds: Array<{ exchanges: Array<{ call: CapturedToolCall; result: string }>; text: string }> = [];
  const model = input.model || AGENT_TEXT_MODEL_FALLBACK;
  const enableNativeWebSearch = Boolean(input.webSearch);

  let accumulated = '';
  // 跨轮累积的提案：模型常在同一轮里「边给商品 A 提案、边调用浏览器抓商品 B」，
  // 若只在收尾轮解析提案，早轮提案会被工具循环吃掉。
  const pendingProposals: AgentProposal[] = [];
  const pushProposals = (calls: CapturedToolCall[]) => {
    if (input.disableProposalTool) return;
    for (const item of calls
      .filter(call => call.name === PROPOSE_IMAGE_ACTION_TOOL.name)
      .map(call => parseProposalArguments(call.arguments))
      .filter((item): item is AgentProposal => item !== null)) {
      const duplicated = pendingProposals.some(other => (
        other.productKey === item.productKey
        && other.prompt === item.prompt
        && other.referencedImageIds.join(',') === item.referencedImageIds.join(',')
      ));
      if (!duplicated) pendingProposals.push(item);
    }
  };

  // 用户消息里的「N 张 + 比例」需求清单（如「2 张 1:1 + 5 张 3:4」或
  // 「一张 1:1 一张 3:4」）。模型可能漏掉其中某些比例（如只出 3:4 忘了 1:1）
  // ——代码层兜底补齐，克隆最近一份提案的 prompt/参考图，只改比例。
  // 已有提案的数量按用户明确说的张数纠正，上限 8。
  // 按从句/转折边界切分后再看否定；「能不能/可不可以/用不用/要不要」是正向能力问句。
  const RATIO_WORDS = '(?:1:1|3:4|9:16|16:9|2:3|3:2|4:5|5:4|4:3|1:4|4:1|1:8|8:1|21:9|正方形|竖版|竖屏|横版|横屏)';
  const CHINESE_COUNT_WORDS = '[零〇一二两三四五六七八九十百千万亿]+';
  const COUNT_TOKEN = `(?:\\d+|${CHINESE_COUNT_WORDS})`;
  const ABILITY_QUESTION_PATTERN = /能\s*不能|可\s*不可以|可以\s*不可以|用\s*不用|要\s*不要/g;
  const CLAUSE_SPLIT_PATTERN = /[，。；\n,、]|但/;
  const NEGATION_TOKEN_PATTERN = /不要|不用|禁止|严禁|避免|无需|无须|不能|不可|不需要|(?<![特分个差性级类识告区鉴派组离])别/g;
  const SEGMENT_RATIO_PATTERN = new RegExp(
    `每张\\s*(${RATIO_WORDS})|(${COUNT_TOKEN})\\s*张(?:(?!${COUNT_TOKEN}\\s*张).)*?(${RATIO_WORDS})|(${COUNT_TOKEN})\\s*张|(?:要|出|做|用|生成)\\s*(${RATIO_WORDS})`,
    'g',
  );
  const CHINESE_COUNT_DIGITS: Record<string, number> = {
    零: 0,
    〇: 0,
    一: 1,
    二: 2,
    两: 2,
    三: 3,
    四: 4,
    五: 5,
    六: 6,
    七: 7,
    八: 8,
    九: 9,
  };
  const CHINESE_COUNT_UNITS: Record<string, number> = {
    十: 10,
    百: 100,
    千: 1000,
    万: 10000,
    亿: 100000000,
  };
  const parseRequestedCount = (raw?: string): number => {
    const value = raw?.trim() || '';
    if (/^\d+$/.test(value)) return Number.parseInt(value, 10);
    let total = 0;
    let section = 0;
    let number = 0;
    for (const char of value) {
      const digit = CHINESE_COUNT_DIGITS[char];
      if (digit !== undefined) {
        number = digit;
        continue;
      }
      const unit = CHINESE_COUNT_UNITS[char];
      if (unit === undefined) continue;
      if (unit < 10000) {
        section += (number || 1) * unit;
      } else {
        section = (section + number) || 1;
        total += section * unit;
        section = 0;
      }
      number = 0;
    }
    return total + section + number;
  };
  const isContinuationText = (text: string): boolean => /^(?:继续|再来|接着|下一个|下一张)[\s，,。.!！]*$/u.test(text.trim());
  const getRatioRequestText = (history: AgentMessage[]): string => {
    const userTexts = history.filter(message => message.role === 'user').map(message => message.text || '');
    const latest = userTexts[userTexts.length - 1] || '';
    if (!isContinuationText(latest)) return latest;
    return [...userTexts].reverse().find(text => !isContinuationText(text)) || '';
  };
  const extractRequestedRatios = (history: AgentMessage[]): { ratio: string; count: number }[] => {
    const requestText = getRatioRequestText(history)
      .replace(/：/g, ':')
      .replace(ABILITY_QUESTION_PATTERN, '');
    const items: { ratio: string; count: number }[] = [];
    const addItem = (raw: string | undefined, parsedCount: number) => {
      const ratio = canonicalizeAspectRatio(raw);
      if (!ratio || !Number.isFinite(parsedCount) || parsedCount < 1) return;
      const count = clampParallelCount(parsedCount);
      const existing = items.find(item => item.ratio === ratio);
      if (existing) existing.count = Math.max(existing.count, count);
      else items.push({ ratio, count });
    };
    let pendingEachCount: number | undefined;
    for (const clause of requestText.split(CLAUSE_SPLIT_PATTERN)) {
      if (!clause.trim()) continue;
      const segments: Array<{ text: string; negated: boolean }> = [];
      let cursor = 0;
      let negated = false;
      const negationRe = new RegExp(NEGATION_TOKEN_PATTERN.source, 'g');
      let negationMatch: RegExpExecArray | null;
      while ((negationMatch = negationRe.exec(clause)) !== null) {
        if (negationMatch.index > cursor) {
          segments.push({ text: clause.slice(cursor, negationMatch.index), negated });
        }
        negated = true;
        cursor = negationMatch.index + negationMatch[0].length;
      }
      if (cursor < clause.length || segments.length === 0) {
        segments.push({ text: clause.slice(cursor), negated });
      }
      for (const segment of segments) {
        if (!segment.text.trim()) continue;
        SEGMENT_RATIO_PATTERN.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = SEGMENT_RATIO_PATTERN.exec(segment.text)) !== null) {
          if (match[1]) {
            if (!segment.negated) addItem(match[1], pendingEachCount ?? 1);
            continue;
          }
          if (match[2] && match[3]) {
            if (!segment.negated) addItem(match[3], parseRequestedCount(match[2]));
            continue;
          }
          if (match[4]) {
            const parsedCount = parseRequestedCount(match[4]);
            if (!segment.negated && Number.isFinite(parsedCount) && parsedCount >= 1) {
              pendingEachCount = clampParallelCount(parsedCount);
            }
            continue;
          }
          if (match[5] && !segment.negated) addItem(match[5], 1);
        }
      }
    }
    return items;
  };
  const hasMultipleSources = () => {
    const productKeys = new Set(pendingProposals.map(proposal => normalizeProductKey(proposal.productKey)).filter(Boolean));
    const productNames = new Set(pendingProposals.map(proposal => proposal.productName?.trim()).filter(Boolean));
    if (productKeys.size > 1 || productNames.size > 1) return true;
    return extractProductLinks(getRatioRequestText(input.history)).length > 1;
  };
  // ——多图分别处理兜底：用户点名「图1和图2都/分别处理」时，模型常只出一个提案、或把多张
  // 被修改图塞进同一提案，导致每次生成都拿到全部参考图（输出拼接/雷同）。这里把被点名的图
  // 拆成每图一个独立提案（refs 只含自己、count=1）。意图层由系统提示词教模型，这里是合同层兜底。
  const SEPARATE_CUE_PATTERN = /都|分别|各自|每张/;
  const MENTION_PATTERN = /图\s*(\d+)/g;
  const ensureSeparateImageEdits = () => {
    if (pendingProposals.length === 0) return;
    const requestText = getRatioRequestText(input.history);
    if (!requestText) return;
    const catalogIds = new Set(input.catalog.map(entry => entry.imgId));
    // 按子句收集被点名的图：同一子句要有「都/分别/各」类提示词，且该子句未被否定
    const mentioned: string[] = [];
    for (const clause of requestText.split(CLAUSE_SPLIT_PATTERN)) {
      if (!SEPARATE_CUE_PATTERN.test(clause)) continue;
      if (new RegExp(NEGATION_TOKEN_PATTERN.source).test(clause)) continue;
      MENTION_PATTERN.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = MENTION_PATTERN.exec(clause)) !== null) {
        const id = `img_${m[1]}`;
        if (catalogIds.has(id) && !mentioned.includes(id)) mentioned.push(id);
      }
    }
    if (mentioned.length < 2) return;
    const mentionedSet = new Set(mentioned);
    // 单参考图提案里的「图N」一律归一为「图1」；先折叠「图1和图2」这类连举，避免变成「图1和图1」
    const renumber = (prompt: string) => prompt
      .replace(/图\s*\d+(?:\s*[和与、,，]\s*图\s*\d+)+/g, '图1')
      .replace(/图\s*\d+/g, '图1');
    const singles = new Map<string, AgentProposal>();
    const passthrough: AgentProposal[] = [];
    for (const proposal of pendingProposals) {
      const hits = proposal.referencedImageIds.filter(id => mentionedSet.has(id));
      if (proposal.action === 'edit' && hits.length >= 2) {
        // 多张被点名图塞进同一提案 → 拆成每图一个独立提案
        for (const id of hits) {
          if (!singles.has(id)) {
            singles.set(id, {
              ...proposal,
              referencedImageIds: [id],
              parallelCount: 1,
              prompt: renumber(proposal.prompt),
            });
          }
        }
      } else if (proposal.action === 'edit' && proposal.referencedImageIds.length === 1 && hits.length === 1) {
        if (!singles.has(hits[0])) singles.set(hits[0], proposal);
      } else {
        passthrough.push(proposal);
      }
    }
    if (singles.size === 0) return; // 模型完全没为被点名图出 edit 提案，不凭空发明
    const template = singles.get(mentioned.find(id => singles.has(id)) as string) as AgentProposal;
    // 按用户点名顺序输出；被点名但无提案覆盖的图，克隆单参考图提案补齐
    const ordered: AgentProposal[] = [];
    for (const id of mentioned) {
      const existing = singles.get(id);
      if (existing) {
        ordered.push(existing);
      } else {
        ordered.push({
          ...template,
          referencedImageIds: [id],
          parallelCount: 1,
          prompt: renumber(template.prompt),
          reason: t('agent.chatLog.fillMentionReason', { id }),
        });
      }
    }
    pendingProposals.splice(0, pendingProposals.length, ...passthrough, ...ordered);
  };
  const ensureRequestedRatios = () => {
    const required = extractRequestedRatios(input.history);
    if (required.length === 0 || pendingProposals.length === 0) return;
    for (const proposal of pendingProposals) {
      const canonical = canonicalizeAspectRatio(proposal.requestedAspectRatio);
      if (canonical) proposal.requestedAspectRatio = canonical;
      const wanted = required.find(item => item.ratio === canonical);
      if (wanted) proposal.parallelCount = wanted.count;
    }
    if (hasMultipleSources()) return;
    const existing = new Set(pendingProposals.map(p => p.requestedAspectRatio).filter(Boolean));
    const missing = required.filter(item => !existing.has(item.ratio));
    if (missing.length === 0) return;
    const base = pendingProposals[pendingProposals.length - 1];
    for (const { ratio, count } of missing) {
      // 只按用户明确说的数量补，禁止克隆 base 的 parallel_count（否则「2 张 1:1 +
      // 5 张 3:4」模型只提 3:4 时会补出 5 张 1:1，超量生成）。
      // prompt 保持模型原文：比例只走参数。仅当模型自己写了 base 比例文字时替换成新比例，不自造。
      const baseRatio = base.requestedAspectRatio?.trim();
      const prompt = baseRatio && base.prompt.includes(baseRatio)
        ? base.prompt.split(baseRatio).join(ratio)
        : base.prompt;
      pendingProposals.push({
        ...base,
        prompt,
        requestedAspectRatio: ratio,
        parallelCount: count,
        reason: t('agent.chatLog.fillRatioReason', { count, ratio }),
      });
    }
  };
  if (cdpEnabled) {
    callbacks.onToolActivity?.(t('agent.chatLog.connectModelTools'));
  }
  const extraToolNames = new Set((input.extraTools || []).map(tool => tool.name));
  const maxToolRounds = Math.max(AGENT_CDP_MAX_TOOL_ROUNDS, input.maxToolRounds ?? 0);
  for (let round = 0; ; round++) {
    if (signal.aborted) return;
    while (toolRounds.length > 1 && estimateAgentTokens(JSON.stringify(toolRounds)) > AGENT_CONTEXT_TARGET_TOKENS / 2) toolRounds.shift();
    const reserved = estimateAgentTokens(instructions) + estimateAgentTokens(JSON.stringify(input.extraTools || [])) + estimateAgentTokens(JSON.stringify(toolRounds));
    const history = fitAgentHistoryToBudget(input.history, Math.max(0, AGENT_CONTEXT_TARGET_TOKENS - reserved)).history;
    const conversation = initConversationState(input.protocol, history, instructions);
    for (const toolRound of toolRounds) appendToolExchange(conversation, toolRound.exchanges, toolRound.text);
    const body = buildAgentRequestBody(
      input.protocol,
      model,
      conversation,
      instructions,
      enableNativeWebSearch,
      cdpEnabled,
      input.extraTools || [],
      input.reasoningEffort || 'low',
      Boolean(input.disableProposalTool),
      input.reasoningEfforts,
    );
    const tokens = estimateAgentTokens(JSON.stringify(body));
    if (tokens > AGENT_CONTEXT_HARD_TOKENS) {
      throw new Error(t('agent.errors.contextTooLong'));
    }
    callbacks.onRequest?.({ model, protocol: input.protocol, instructions, body: JSON.stringify(body, null, 2), tokens });
    // 超时/网络错误只重试当前模型流，不重跑已经执行过的浏览器工具。
    const roundResult = await runAgentRequestWithRetry(
      (attemptSignal, resetIdle) => streamAgentRound(baseUrl, input, body, callbacks, attemptSignal, resetIdle),
      signal,
      AGENT_CHAT_ATTEMPT_TIMEOUT_MS,
      {
        idle: true,
        onRetry: callbacks.onRetry,
        onResetAttempt: callbacks.onResetAttempt,
      },
    );
    if (signal.aborted) return;

    // 跨轮文本拼接：中间轮的过渡语（如「我先打开这个链接看看」）与最终答复都展示
    if (round > 0 && accumulated.length > 0 && roundResult.text.length > 0) {
      accumulated += '\n\n';
      callbacks.onDelta('\n\n');
    }
    accumulated += roundResult.text;

    const executableCalls = roundResult.toolCalls.filter(call =>
      (cdpEnabled && isAgentCdpTool(call.name)) || extraToolNames.has(call.name));
    const canContinue = round < maxToolRounds - 1;

    // 同一轮里既读页面又提案时，必须先执行浏览器工具；否则提案是空的，页面也没打开。
    // 提案本身不丢：先累积，待工具循环收尾后统一交给调用方排队。
    pushProposals(roundResult.toolCalls);
    if (executableCalls.length > 0) {
      const exchanges: Array<{ call: CapturedToolCall; result: string }> = [];
      for (const call of executableCalls) {
        if (signal.aborted) return;
        if (!(cdpEnabled && isAgentCdpTool(call.name))) {
          if (!input.executeTool) continue;
          const customResult = await executeExtraTool(input.executeTool, call);
          if (signal.aborted) return;
          exchanges.push({ call, result: typeof customResult === 'string' ? customResult : customResult.output });
          if (typeof customResult !== 'string' && customResult.stop) {
            callbacks.onDone(customResult.text || accumulated, null);
            return;
          }
          continue;
        }
        if (!canContinue) continue;
        callbacks.onToolActivity?.(t('agent.chatLog.callBrowserTool', { name: normalizeCdpToolName(call.name) }));
        const result = await executeCdpCall(input.cdpExecutor!, call, callbacks.onToolActivity);
        exchanges.push({ call, result });
        if (result.trim()) {
          accumulated += `\n\n${result.trim()}`;
          callbacks.onDelta(`\n\n${result.trim()}`);
        }
      }
      if (canContinue) {
        toolRounds.push({ exchanges, text: roundResult.text });
        continue;
      }
      if (exchanges.length > 0 && input.disableProposalTool) {
        const notice = `${accumulated ? '\n\n' : ''}${t('agent.errors.drawToolLimit')}`;
        accumulated += notice;
        callbacks.onDelta(notice);
      }
    }

    if (pendingProposals.length > 0) {
      ensureSeparateImageEdits();
      ensureRequestedRatios();
      callbacks.onDone(accumulated, pendingProposals[0], pendingProposals);
      return;
    }
    const fallbackArgs = roundResult.toolCalls.length > 0
      ? roundResult.toolCalls[roundResult.toolCalls.length - 1].arguments
      : '';
    callbacks.onDone(accumulated, input.disableProposalTool ? null : parseProposalArguments(fallbackArgs));
    return;
  }
}

/** 单轮流式请求：发出 body，解析 SSE，返回本轮文本与完整工具调用列表 */
async function streamAgentRound(
  baseUrl: string,
  input: StreamAgentInput,
  body: Record<string, unknown>,
  callbacks: StreamAgentCallbacks,
  signal: AbortSignal,
  resetIdle?: () => void,
): Promise<RoundResult> {
  const response = await fetch('/api/nova/proxy/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol: input.protocol,
      baseUrl,
      apiKey: input.apiKey,
      model: input.model,
      stream: true,
      requestBody: body,
    }),
    signal,
  });

  if (!response.ok) {
    throw await readHttpError(response);
  }
  if (!response.body) {
    throw new Error(t('agent.errors.noReadableStream'));
  }

  let accumulated = '';
  const toolCalls = new Map<string, CapturedToolCall>();
  const streamState = {
    get accumulated() { return accumulated; },
    setAccumulated: (next: string) => { accumulated = next; },
    toolCalls,
    hasDeltaReasoning: false,
  };

  await readSseStream(response.body, signal, (event) => {
    resetIdle?.();
    if (!event.data) return;
    if (event.data === '[DONE]') {
      return;
    }

    let payload: ResponsesEventEnvelope | ChatCompletionsEventEnvelope | MessagesEventEnvelope | Record<string, unknown>;
    try {
      payload = JSON.parse(event.data);
    } catch {
      return;
    }

    handleAgentStreamEvent(input.protocol, payload, event.event || '', callbacks, streamState);
  });

  return {
    text: accumulated,
    toolCalls: [...toolCalls.values()].filter(call => call.name.length > 0),
  };
}

export async function describeImage(
  apiKey: string,
  model: string,
  protocol: TextProviderProtocol,
  imageDataUrl: string,
  signal?: AbortSignal,
  baseUrl: string = '',
  reasoningEfforts?: readonly AgentReasoningEffort[],
  reasoningEffort?: AgentReasoningEffort,
): Promise<string> {
  return runAgentRequestWithRetry(
    attemptSignal => requestImageDescription(baseUrl, apiKey, model, protocol, imageDataUrl, attemptSignal, reasoningEfforts, reasoningEffort),
    signal,
    AGENT_IMAGE_DESCRIBE_ATTEMPT_TIMEOUT_MS,
  );
}

async function requestImageDescription(
  baseUrl: string,
  apiKey: string,
  model: string,
  protocol: TextProviderProtocol,
  imageDataUrl: string,
  signal: AbortSignal,
  reasoningEfforts?: readonly AgentReasoningEffort[],
  reasoningEffort?: AgentReasoningEffort,
): Promise<string> {
  const body = buildSimpleProxyTextRequestBody(
    protocol,
    model || AGENT_TEXT_MODEL_FALLBACK,
    [
      { type: 'text', text: getAgentImageDescribePrompt(getLocale()) },
      { type: 'image', imageDataUrl },
    ],
    { reasoningEffort: reasoningEffort ?? 'low', reasoningEfforts },
  );

  const response = await fetch('/api/nova/proxy/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol,
      baseUrl,
      apiKey,
      model,
      stream: false,
      requestBody: body,
    }),
    signal,
  });

  if (!response.ok) {
    throw await readHttpError(response);
  }

  const data = await response.json().catch(() => null);
  if (!data) return '';
  return extractTextOutput(protocol, data).trim();
}

/** 上传视频到上游 Files API（purpose=user_data），返回 file_id。 */
export async function uploadAgentVideoFile(
  apiKey: string,
  baseUrl: string,
  file: File,
  signal?: AbortSignal,
): Promise<string> {
  if (!apiKey || !baseUrl) throw new Error(t('agent.errors.needVideoModel'));
  return runAgentRequestWithRetry(async attemptSignal => {
    const form = new FormData();
    form.append('purpose', 'user_data');
    form.append('file', file, file.name);
    const response = await fetch('/api/nova/proxy/files', {
      method: 'POST',
      headers: {
        'x-nova-base-url': baseUrl,
        'x-nova-api-key': apiKey,
      },
      body: form,
      signal: attemptSignal,
    });
    if (!response.ok) throw await readHttpError(response);
    const data = await response.json().catch(() => null) as {
      id?: unknown;
      file?: { id?: unknown };
      error?: { message?: string };
    } | null;
    if (data?.error?.message) throw new Error(data.error.message);
    const fileId = typeof data?.id === 'string'
      ? data.id
      : (typeof data?.file?.id === 'string' ? data.file.id : '');
    if (!fileId) throw new Error(t('agent.errors.videoUploadFailed'));
    return fileId;
  }, signal, AGENT_VIDEO_UPLOAD_ATTEMPT_TIMEOUT_MS);
}

/**
 * 用独立的视频理解模型（Responses API + server 端 video_read 工具）分析视频。
 * 一次请求内由上游完成取帧/音频与作答，返回综合理解文本。
 */
export async function describeVideo(
  apiKey: string,
  model: string,
  baseUrl: string,
  fileId: string,
  question: string,
  signal?: AbortSignal,
): Promise<string> {
  if (!apiKey || !baseUrl || !model) throw new Error(t('agent.errors.needVideoModel'));
  const body = {
    model,
    tools: [{ type: 'video_read', execution: 'server' }],
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_video_reference', execution: 'server', file_id: fileId },
          { type: 'input_text', text: buildAgentVideoUnderstandingPrompt(question, getLocale()) },
        ],
      },
    ],
  };
  return runAgentRequestWithRetry(async attemptSignal => {
    const response = await fetch('/api/nova/proxy/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        protocol: 'openai-responses',
        baseUrl,
        apiKey,
        model,
        stream: false,
        requestBody: body,
      }),
      signal: attemptSignal,
    });
    if (!response.ok) throw await readHttpError(response);
    const data = await response.json().catch(() => null);
    if (!data) return '';
    if (typeof data === 'object' && 'error' in data) {
      const err = (data as { error?: { message?: string } }).error;
      if (err?.message) throw new Error(err.message);
    }
    return extractTextOutput('openai-responses', data).trim();
  }, signal, AGENT_VIDEO_DESCRIBE_ATTEMPT_TIMEOUT_MS);
}

/**
 * 用抽帧图片分析视频：走普通文本代理的视觉输入，不依赖上游 Files API。
 * 输入为若干张 JPEG data URL，返回模型对视频的综合理解文本。
 */
export async function describeVideoFrames(
  apiKey: string,
  model: string,
  baseUrl: string,
  protocol: TextProviderProtocol,
  frameDataUrls: string[],
  question: string,
  transcript: string,
  signal?: AbortSignal,
): Promise<string> {
  if (!apiKey || !baseUrl || !model || frameDataUrls.length === 0) {
    throw new Error(t('agent.errors.needVideoModel'));
  }
  const prompt = buildAgentVideoUnderstandingPrompt(question, getLocale());
  const parts: TextContentPart[] = [
    {
      type: 'text',
      text: transcript
        ? `${prompt}\n\n以下是从视频音轨转写出的文字（可能存在识别误差，请结合画面判断）：\n${transcript}`
        : `${prompt}\n\n以下是从视频中按时间顺序抽取的画面帧。`,
    },
    ...frameDataUrls.map(imageDataUrl => ({ type: 'image' as const, imageDataUrl })),
  ];
  // 图片输入先走 chat-completions（网关兼容性最好），失败再回退到模型自身协议。
  const protocols: TextProviderProtocol[] = protocol === 'openai-chat-completions'
    ? [protocol]
    : ['openai-chat-completions', protocol];
  let lastError: Error | null = null;
  for (const attemptProtocol of protocols) {
    try {
      const requestBody = buildSimpleProxyTextRequestBody(attemptProtocol, model, parts, {
        stream: false,
        maxTokens: 4096,
      });
      const text = await runAgentRequestWithRetry(async attemptSignal => {
        const response = await fetch('/api/nova/proxy/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            protocol: attemptProtocol,
            baseUrl,
            apiKey,
            model,
            stream: false,
            requestBody,
          }),
          signal: attemptSignal,
        });
        if (!response.ok) throw await readHttpError(response);
        const data = await response.json().catch(() => null);
        if (!data) return '';
        if (typeof data === 'object' && 'error' in data) {
          const err = (data as { error?: { message?: string } }).error;
          if (err?.message) throw new Error(err.message);
        }
        return extractTextOutput(attemptProtocol, data).trim();
      }, signal, AGENT_VIDEO_DESCRIBE_ATTEMPT_TIMEOUT_MS);
      if (text) return text;
      lastError = new Error(t('agent.errors.videoDescribeEmpty'));
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
    }
  }
  throw lastError || new Error(t('agent.errors.videoDescribeEmpty'));
}

export interface UploadedVideoTemp {
  id: string;
  durationSeconds: number;
  width: number;
  height: number;
  sourceFps: number;
  hasAudio: boolean;
}

/** 把视频临时存到本机后端，返回 video_id 与元数据；不经过上游 Files API。 */
export async function uploadAgentVideoToTemp(
  file: File,
  signal?: AbortSignal,
): Promise<UploadedVideoTemp> {
  const response = await fetch('/api/nova/video/temp', {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'x-video-name': file.name,
    },
    body: file,
    signal,
  });
  if (!response.ok) throw await readHttpError(response);
  const data = await response.json().catch(() => null) as {
    id?: unknown;
    videoId?: unknown;
    durationSeconds?: unknown;
    width?: unknown;
    height?: unknown;
    sourceFps?: unknown;
    hasAudio?: unknown;
    error?: string;
  } | null;
  if (data?.error) throw new Error(data.error);
  const id = typeof data?.id === 'string' ? data.id : (typeof data?.videoId === 'string' ? data.videoId : '');
  if (!id) throw new Error(t('agent.errors.videoUploadFailed'));
  return {
    id,
    durationSeconds: Number(data?.durationSeconds) || 0,
    width: Number(data?.width) || 0,
    height: Number(data?.height) || 0,
    sourceFps: Number(data?.sourceFps) || 0,
    hasAudio: data?.hasAudio === true,
  };
}

/** 分析结束后删除临时视频；失败不影响结果。 */
export async function deleteAgentVideoTemp(id: string): Promise<void> {
  if (!id) return;
  try {
    await fetch(`/api/nova/video/temp/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      keepalive: true,
    });
  } catch {
    // 临时文件服务端也会按 TTL 清理
  }
}

/**
 * 从中转不支持 video_read 时的兜底：由本地后端按均匀间隔抽一组帧，
 * 再作为普通视觉输入交给模型。返回 JPEG data URL 列表。
 */
export async function readAgentVideoFrames(
  video: UploadedVideoTemp,
  signal?: AbortSignal,
): Promise<string[]> {
  if (!video.id) return [];
  const duration = Math.max(video.durationSeconds || 0, 0.5);
  // 目标约 8 帧；后端 fps 下限 0.25，长视频最多约 25 帧，避免请求体过大。
  const fps = Math.max(0.25, Math.min(1, 8 / duration));
  const response = await fetch(`/api/nova/video/temp/${encodeURIComponent(video.id)}/read`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startSeconds: 0,
      endSeconds: Math.min(duration, 100),
      fps,
      width: 768,
      height: 432,
      modalities: ['frames'],
    }),
    signal,
  });
  if (!response.ok) throw await readHttpError(response);
  const data = await response.json().catch(() => null) as {
    frames?: Array<{ timestampSeconds?: number; imageUrl?: string }>;
  } | null;
  return (data?.frames || [])
    .map(frame => frame.imageUrl || '')
    .filter(url => url.startsWith('data:image/'));
}

/**
 * 抽取视频音轨并走 Whisper 兼容接口转写；中转未实现该接口时返回空串，
 * 由调用方继续只基于画面分析。最多处理前 165 秒，避免长视频拖慢首轮。
 */
export async function transcribeAgentVideoAudio(
  apiKey: string,
  baseUrl: string,
  video: UploadedVideoTemp,
  signal?: AbortSignal,
): Promise<string> {
  if (!apiKey || !baseUrl || !video.id || !video.hasAudio) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener('abort', forwardAbort, { once: true });
  const requestSignal = controller.signal;
  const maxChunkSeconds = 55;
  const totalSeconds = Math.min(video.durationSeconds || 0, 165);
  const pieces: string[] = [];
  try {
    for (let start = 0; start < totalSeconds; start += maxChunkSeconds) {
      const end = Math.min(totalSeconds, start + maxChunkSeconds);
      const readResponse = await fetch(`/api/nova/video/temp/${encodeURIComponent(video.id)}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startSeconds: start,
          endSeconds: end,
          modalities: ['audio'],
        }),
        signal: requestSignal,
      });
      if (!readResponse.ok) throw await readHttpError(readResponse);
      const readData = await readResponse.json().catch(() => null) as {
        audio?: { audioUrl?: string } | null;
      } | null;
      const audioUrl = readData?.audio?.audioUrl;
      if (!audioUrl) continue;
      const audioBlob = await (await fetch(audioUrl)).blob();
      const form = new FormData();
      form.append('file', new File([audioBlob], `audio-${start}.wav`, { type: 'audio/wav' }));
      form.append('model', 'whisper-1');
      form.append('response_format', 'json');
      const response = await fetch('/api/nova/proxy/audio/transcriptions', {
        method: 'POST',
        headers: {
          'x-nova-base-url': baseUrl,
          'x-nova-api-key': apiKey,
        },
        body: form,
        signal: requestSignal,
      });
      if (!response.ok) throw await readHttpError(response);
      const data = await response.json().catch(() => null) as { text?: unknown } | null;
      if (typeof data?.text === 'string' && data.text.trim()) pieces.push(data.text.trim());
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
  }
  return pieces.join('\n');
}

type VideoReadCallItem = {
  type?: string;
  call_id?: string;
  start_seconds?: number;
  end_seconds?: number;
  modalities?: string[];
  frames?: {
    fps?: number;
    size?: { width?: number; height?: number };
    crop?: { x?: number; y?: number; width?: number; height?: number };
  };
  compression?: number;
};

interface DescribeVideoClientReadsOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  video: UploadedVideoTemp;
  question: string;
  signal?: AbortSignal;
}

function extractResponsesOutputText(data: unknown): string {
  const record = data as {
    output_text?: unknown;
    output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }>;
  };
  if (typeof record?.output_text === 'string') return record.output_text.trim();
  return (record?.output ?? [])
    .flatMap(item => (item.type === 'message' ? item.content ?? [] : []))
    .filter(part => part.type === 'output_text' && typeof part.text === 'string')
    .map(part => part.text as string)
    .join('')
    .trim();
}

/**
 * 客户端 video_read 协议：
 * 1) 用 video_id 引用本机临时视频；2) 模型按需请求时间段/帧率/音频；
 * 3) 本地后端用 ffmpeg 抽帧取音，作为 tool output 回传；4) 多轮直到模型给出结论。
 */
export async function describeVideoClientReads(
  options: DescribeVideoClientReadsOptions,
): Promise<string> {
  const { apiKey, model, baseUrl, video, question, signal } = options;
  if (!apiKey || !baseUrl || !model || !video.id) throw new Error(t('agent.errors.needVideoModel'));
  const tools = [{ type: 'video_read', execution: 'client' }];
  let input: Array<Record<string, unknown>> = [
    {
      role: 'user',
      content: [
        { type: 'input_video_reference', execution: 'client', video_id: video.id },
        { type: 'input_text', text: buildAgentVideoUnderstandingPrompt(question, getLocale()) },
      ],
    },
  ];
  let lastText = '';
  const maxRounds = 6;

  for (let round = 0; round < maxRounds; round += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const requestBody = {
      model,
      store: false,
      include: ['reasoning.encrypted_content'],
      tools,
      input,
    };
    const data = await runAgentRequestWithRetry(async attemptSignal => {
      const response = await fetch('/api/nova/proxy/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          protocol: 'openai-responses',
          baseUrl,
          apiKey,
          model,
          stream: false,
          requestBody,
        }),
        signal: attemptSignal,
      });
      if (!response.ok) throw await readHttpError(response);
      const payload = await response.json().catch(() => null);
      if (!payload) throw new Error(t('agent.errors.videoDescribeEmpty'));
      if (typeof payload === 'object' && 'error' in payload) {
        const err = (payload as { error?: { message?: string } }).error;
        if (err?.message) throw new Error(err.message);
      }
      return payload as Record<string, unknown>;
    }, signal, AGENT_VIDEO_DESCRIBE_ATTEMPT_TIMEOUT_MS);

    const output = Array.isArray(data.output) ? data.output as Array<Record<string, unknown> & VideoReadCallItem> : [];
    const calls = output.filter(item => item.type === 'video_metadata_call' || item.type === 'video_read_call');
    const text = extractResponsesOutputText(data);
    if (text) lastText = text;
    if (calls.length === 0) return lastText || t('agent.errors.videoDescribeEmpty');

    const callOutputs: Array<Record<string, unknown>> = [];
    for (const call of calls) {
      if (!call.call_id) continue;
      if (call.type === 'video_metadata_call') {
        callOutputs.push({
          type: 'video_metadata_call_output',
          execution: 'client',
          call_id: call.call_id,
          output: {
            duration_seconds: video.durationSeconds,
            width: video.width,
            height: video.height,
            source_fps: video.sourceFps || 30,
            has_audio: video.hasAudio,
          },
        });
        continue;
      }
      const startSeconds = Number(call.start_seconds) || 0;
      const endSeconds = Number(call.end_seconds) || Math.min(video.durationSeconds, startSeconds + 3);
      const fps = Number(call.frames?.fps) || 2;
      const width = Number(call.frames?.size?.width) || 768;
      const height = Number(call.frames?.size?.height) || 432;
      const modalities = Array.isArray(call.modalities) && call.modalities.length > 0 ? call.modalities : ['frames'];
      const readResponse = await fetch(`/api/nova/video/temp/${encodeURIComponent(video.id)}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startSeconds,
          endSeconds,
          fps,
          width,
          height,
          crop: call.frames?.crop,
          modalities,
        }),
        signal,
      });
      if (!readResponse.ok) throw await readHttpError(readResponse);
      const readData = await readResponse.json().catch(() => null) as {
        frames?: Array<{ timestampSeconds?: number; imageUrl?: string }>;
        audio?: { startSeconds?: number; audioUrl?: string } | null;
        note?: string;
      } | null;
      if (!readData) throw new Error(t('agent.errors.videoDescribeEmpty'));
      if (readData.note && (!readData.frames?.length) && !readData.audio) {
        callOutputs.push({
          type: 'video_read_call_output',
          execution: 'client',
          call_id: call.call_id,
          status: 'completed',
          output: readData.note,
        });
        continue;
      }
      callOutputs.push({
        type: 'video_read_call_output',
        execution: 'client',
        call_id: call.call_id,
        status: 'completed',
        output: {
          frames: (readData.frames || []).map(frame => ({
            timestamp_seconds: Number(frame.timestampSeconds) || 0,
            image_url: frame.imageUrl || '',
          })),
          ...(readData.audio?.audioUrl ? {
            audio: {
              start_seconds: Number(readData.audio.startSeconds) || startSeconds,
              audio_url: readData.audio.audioUrl,
            },
          } : {}),
          ...(typeof call.compression === 'number' ? { compression: call.compression } : {}),
        },
      });
    }
    input = [...input, ...output, ...callOutputs];
  }

  return lastText || t('agent.errors.videoDescribeEmpty');
}

function buildAgentRequestBody(
  protocol: TextProviderProtocol,
  model: string,
  conversation: ConversationState,
  instructions: string,
  enableNativeWebSearch: boolean,
  enableCdpTools: boolean,
  extraTools: NovaAgentToolDef[] = [],
  reasoningEffort: AgentReasoningEffort = 'low',
  disableProposalTool = false,
  reasoningEfforts?: readonly AgentReasoningEffort[],
) {
  const cdpTools = [...(enableCdpTools ? AGENT_CDP_TOOLS : []), ...extraTools];
  const reasoningFields = agentReasoningRequestFields(protocol, model, reasoningEffort, true, reasoningEfforts);

  if (protocol === 'openai-chat-completions') {
    return {
      model,
      stream: true,
      messages: conversation.kind === 'chat' ? conversation.messages : [],
      ...reasoningFields,
      tools: [
        ...(disableProposalTool ? [] : [{
          type: 'function' as const,
          function: {
            name: PROPOSE_IMAGE_ACTION_TOOL.name,
            description: PROPOSE_IMAGE_ACTION_TOOL.description,
            parameters: PROPOSE_IMAGE_ACTION_TOOL.parameters,
          },
        }]),
        ...cdpTools.map(tool => ({
          type: 'function' as const,
          function: { name: tool.name, description: tool.description, parameters: tool.parameters },
        })),
      ],
      tool_choice: 'auto' as const,
    };
  }

  if (protocol === 'anthropic-messages') {
    return {
      model,
      stream: true,
      max_tokens: 4096,
      system: instructions,
      ...reasoningFields,
      messages: conversation.kind === 'anthropic' ? conversation.messages : [],
      tools: [
        ...(disableProposalTool ? [] : [{
          name: PROPOSE_IMAGE_ACTION_TOOL.name,
          description: PROPOSE_IMAGE_ACTION_TOOL.description,
          input_schema: PROPOSE_IMAGE_ACTION_TOOL.parameters,
        }]),
        ...cdpTools.map(tool => ({ name: tool.name, description: tool.description, input_schema: tool.parameters })),
        ...(enableNativeWebSearch ? [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }] : []),
      ],
    };
  }

  if (protocol === 'google-gemini') {
    return {
      contents: conversation.kind === 'gemini' ? conversation.contents : [],
      tools: [
        {
          function_declarations: [
            ...(disableProposalTool ? [] : [{
              name: PROPOSE_IMAGE_ACTION_TOOL.name,
              description: PROPOSE_IMAGE_ACTION_TOOL.description,
              parameters: PROPOSE_IMAGE_ACTION_TOOL.parameters,
            }]),
            ...cdpTools.map(tool => ({ name: tool.name, description: tool.description, parameters: tool.parameters })),
          ],
        },
        ...(enableNativeWebSearch ? [{ google_search: {} }] : []),
      ],
      generationConfig: reasoningFields,
    };
  }

  return {
    model,
    stream: true,
    ...reasoningFields,
    instructions,
    tools: [
      ...(disableProposalTool ? [] : [PROPOSE_IMAGE_ACTION_TOOL]),
      ...cdpTools.map(tool => ({
        type: 'function' as const,
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      })),
      ...(enableNativeWebSearch ? [{ type: 'web_search' as const }] : []),
    ],
    tool_choice: 'auto' as const,
    input: conversation.kind === 'responses' ? conversation.input : [],
  };
}

function handleAgentStreamEvent(
  protocol: TextProviderProtocol,
  payload: ResponsesEventEnvelope | ChatCompletionsEventEnvelope | MessagesEventEnvelope | Record<string, unknown>,
  rawEventType: string,
  callbacks: StreamAgentCallbacks,
  state: {
    accumulated: string;
    setAccumulated: (value: string) => void;
    toolCalls: Map<string, CapturedToolCall>;
    hasDeltaReasoning?: boolean;
  },
) {
  if (protocol === 'openai-chat-completions') {
    const chunk = payload as ChatCompletionsEventEnvelope;
    if (rawEventType === 'error' || chunk.error?.message) {
      throw new Error(chunk.error?.message || chunk.message || t('agent.errors.modelReturnedError'));
    }
    const choice = chunk.choices?.[0];
    if (!choice) return;

    const reasoningDelta = [
      choice.delta?.reasoning_content,
      choice.delta?.reasoning,
      choice.delta?.reasoning_text,
    ].find(value => typeof value === 'string' && value.length > 0);
    if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
      state.hasDeltaReasoning = true;
      callbacks.onReasoning(reasoningDelta);
    }

    const deltaContent = choice.delta?.content;
    const textDelta = typeof deltaContent === 'string'
      ? deltaContent
      : Array.isArray(deltaContent)
        ? deltaContent.filter(part => part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('')
        : '';
    if (textDelta) {
      state.setAccumulated(state.accumulated + textDelta);
      callbacks.onDelta(textDelta);
    }

    // 流式工具调用：首个 chunk 带 id/name，后续 chunk 只拼 arguments 片段
    for (const toolCall of choice.delta?.tool_calls || []) {
      const key = String(typeof toolCall.index === 'number' ? toolCall.index : 0);
      const draft = state.toolCalls.get(key) || { id: '', name: '', arguments: '' };
      if (typeof toolCall.id === 'string' && toolCall.id.length > 0) draft.id = toolCall.id;
      if (typeof toolCall.function?.name === 'string' && toolCall.function.name.length > 0) draft.name = toolCall.function.name;
      if (typeof toolCall.function?.arguments === 'string') draft.arguments += toolCall.function.arguments;
      callbacks.onToolArgsDelta?.({ id: draft.id, name: draft.name, arguments: draft.arguments });
      state.toolCalls.set(key, draft);
    }

    const reasoningFull = [
      choice.message?.reasoning_content,
      choice.message?.reasoning,
      choice.message?.reasoning_text,
    ].find(value => typeof value === 'string' && value.length > 0);
    // 仅在流式未接收过增量 reasoning 时才输出，避免尾包全量 reasoning 重复追加
    if (!state.hasDeltaReasoning && typeof reasoningFull === 'string' && reasoningFull.length > 0) {
      state.hasDeltaReasoning = true;
      callbacks.onReasoning(reasoningFull);
    }

    // 非流式兜底：完整 message 里带完整 tool_calls
    for (const toolCall of choice.message?.tool_calls || []) {
      const name = typeof toolCall.function?.name === 'string' ? toolCall.function.name : '';
      const args = typeof toolCall.function?.arguments === 'string' ? toolCall.function.arguments : '';
      if (!name && !args) continue;
      state.toolCalls.set(`msg_${state.toolCalls.size}`, {
        id: typeof toolCall.id === 'string' ? toolCall.id : '',
        name,
        arguments: args,
      });
    }
    return;
  }

  if (protocol === 'anthropic-messages') {
    const chunk = payload as MessagesEventEnvelope;
    const eventType = chunk.type || rawEventType || '';
    if (eventType === 'content_block_start') {
      if (chunk.content_block?.type === 'text' && typeof chunk.content_block.text === 'string') {
        state.setAccumulated(state.accumulated + chunk.content_block.text);
        callbacks.onDelta(chunk.content_block.text);
      }
      if (chunk.content_block?.type === 'thinking' && typeof chunk.content_block.text === 'string' && chunk.content_block.text.length > 0) {
        callbacks.onReasoning(chunk.content_block.text);
      }
      if (chunk.content_block?.type === 'tool_use' && typeof chunk.index === 'number') {
        const input = chunk.content_block.input;
        state.toolCalls.set(String(chunk.index), {
          id: typeof chunk.content_block.id === 'string' ? chunk.content_block.id : '',
          name: typeof chunk.content_block.name === 'string' ? chunk.content_block.name : '',
          arguments: input && typeof input === 'object' && Object.keys(input as Record<string, unknown>).length > 0
            ? JSON.stringify(input)
            : '',
        });
      }
      return;
    }
    if (eventType === 'content_block_delta') {
      if (chunk.delta?.type === 'thinking_delta' && typeof chunk.delta?.thinking === 'string') {
        callbacks.onReasoning(chunk.delta.thinking);
      }
      if (typeof chunk.delta?.text === 'string') {
        state.setAccumulated(state.accumulated + chunk.delta.text);
        callbacks.onDelta(chunk.delta.text);
      }
      if (typeof chunk.delta?.partial_json === 'string') {
        const key = String(typeof chunk.index === 'number' ? chunk.index : 0);
        const draft = state.toolCalls.get(key) || { id: '', name: '', arguments: '' };
        draft.arguments += chunk.delta.partial_json;
        callbacks.onToolArgsDelta?.({ id: draft.id, name: draft.name, arguments: draft.arguments });
        state.toolCalls.set(key, draft);
      }
      return;
    }
    if (eventType === 'message_stop') {
      // 非流式兜底：完整 message 里带 tool_use 且流式过程未捕获到时补齐
      if (state.toolCalls.size === 0) {
        for (const part of chunk.message?.content || []) {
          if (part.type !== 'tool_use' || !part.input) continue;
          state.toolCalls.set(`stop_${state.toolCalls.size}`, {
            id: typeof part.id === 'string' ? part.id : '',
            name: typeof part.name === 'string' ? part.name : '',
            arguments: JSON.stringify(part.input),
          });
        }
      }
      return;
    }
    if (eventType === 'error') {
      throw new Error(chunk.error?.message || t('agent.errors.modelReturnedError'));
    }
    return;
  }

  if (protocol === 'google-gemini') {
    const chunk = payload as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean; functionCall?: { name?: string; args?: unknown } }> } }>;
      error?: { message?: string };
    };
    if (chunk.error?.message) throw new Error(chunk.error.message);
    for (const candidate of chunk.candidates || []) {
      for (const part of candidate.content?.parts || []) {
        if (typeof part.text === 'string' && part.text.length > 0) {
          if (part.thought === true) {
            callbacks.onReasoning(part.text);
          } else {
            state.setAccumulated(state.accumulated + part.text);
            callbacks.onDelta(part.text);
          }
        }
        if (part.functionCall?.name) {
          const args = JSON.stringify(part.functionCall.args || {});
          // gemini 的 functionCall 一次性完整下发；按 name+args 去重防止重复 chunk
          const duplicated = [...state.toolCalls.values()].some(call => call.name === part.functionCall!.name && call.arguments === args);
          if (!duplicated) {
            state.toolCalls.set(`fn_${state.toolCalls.size}`, {
              id: part.functionCall.name,
              name: part.functionCall.name,
              arguments: args,
            });
          }
        }
      }
    }
    return;
  }

  const chunk = payload as ResponsesEventEnvelope;
  const eventType = chunk.type || rawEventType || '';
  if (eventType === 'response.reasoning_summary_text.delta') {
    const delta = typeof chunk.delta === 'string' ? chunk.delta : '';
    if (delta) callbacks.onReasoning(delta);
    return;
  }
  if (eventType === 'response.reasoning_summary_part.added') {
    callbacks.onReasoning('\n');
    return;
  }
  if (eventType === 'response.output_text.delta') {
    const delta = typeof chunk.delta === 'string' ? chunk.delta : '';
    if (delta) {
      state.setAccumulated(state.accumulated + delta);
      callbacks.onDelta(delta);
    }
    return;
  }
  if (eventType === 'response.output_text.done') {
    if (typeof chunk.text === 'string' && chunk.text.length > state.accumulated.length) {
      const tail = chunk.text.slice(state.accumulated.length);
      if (tail) {
        state.setAccumulated(chunk.text);
        callbacks.onDelta(tail);
      }
    }
    return;
  }
  // responses 协议的工具调用：output_item.added 带 id/name，arguments 经 delta/done 拼装；
  // 这些事件都带 output_index，用它对齐同一次调用
  const responsesToolKey = (item?: { id?: string; call_id?: string }) =>
    typeof chunk.output_index === 'number'
      ? `out_${chunk.output_index}`
      : chunk.item_id || item?.call_id || item?.id || `auto_${state.toolCalls.size}`;
  if (eventType === 'response.output_item.added') {
    const item = chunk.item;
    if (item?.type === 'function_call') {
      state.toolCalls.set(responsesToolKey(item), {
        id: item.call_id || item.id || '',
        name: item.name || '',
        arguments: typeof item.arguments === 'string' ? item.arguments : '',
      });
    }
    return;
  }
  if (eventType === 'response.function_call_arguments.delta') {
    if (typeof chunk.delta === 'string') {
      const key = responsesToolKey();
      const draft = state.toolCalls.get(key) || { id: '', name: '', arguments: '' };
      draft.arguments += chunk.delta;
      callbacks.onToolArgsDelta?.({ id: draft.id, name: draft.name, arguments: draft.arguments });
      state.toolCalls.set(key, draft);
    }
    return;
  }
  if (eventType === 'response.function_call_arguments.done') {
    if (typeof chunk.arguments === 'string' && chunk.arguments.length > 0) {
      const key = responsesToolKey();
      const draft = state.toolCalls.get(key) || { id: '', name: '', arguments: '' };
      draft.arguments = chunk.arguments;
      state.toolCalls.set(key, draft);
    }
    return;
  }
  if (eventType === 'response.output_item.done') {
    const item = chunk.item;
    if (item?.type === 'function_call') {
      const key = responsesToolKey(item);
      const draft = state.toolCalls.get(key) || { id: '', name: '', arguments: '' };
      draft.id = item.call_id || item.id || draft.id;
      draft.name = item.name || draft.name;
      if (typeof item.arguments === 'string' && item.arguments.length > 0) draft.arguments = item.arguments;
      state.toolCalls.set(key, draft);
    }
    return;
  }
  if (eventType === 'response.completed') {
    const fullText = chunk.response?.output_text;
    if (typeof fullText === 'string' && fullText.length > state.accumulated.length) {
      const tail = fullText.slice(state.accumulated.length);
      if (tail) {
        state.setAccumulated(fullText);
        callbacks.onDelta(tail);
      }
    }
    // 兜底：completed 里的完整 output 补齐流式过程中漏掉的调用
    for (const item of chunk.response?.output || []) {
      if (item.type !== 'function_call') continue;
      const id = item.call_id || item.id || '';
      const existingKey = [...state.toolCalls.entries()].find(([, call]) =>
        (id && call.id === id) || (item.name && call.name === item.name),
      )?.[0];
      const draft = existingKey !== undefined
        ? state.toolCalls.get(existingKey)!
        : { id: '', name: '', arguments: '' };
      draft.id = id || draft.id;
      draft.name = item.name || draft.name;
      if (typeof item.arguments === 'string' && item.arguments.length > 0) draft.arguments = item.arguments;
      state.toolCalls.set(existingKey ?? `done_${state.toolCalls.size}`, draft);
    }
    return;
  }
  if (eventType === 'error' || eventType === 'response.error') {
    throw new Error(chunk.error?.message || chunk.message || t('agent.errors.modelReturnedError'));
  }
}

function createAttemptSignal(parentSignal?: AbortSignal): {
  signal: AbortSignal;
  abort: (reason?: unknown) => void;
  cleanup: () => void;
} {
  const controller = new AbortController();
  if (!parentSignal) {
    return {
      signal: controller.signal,
      abort: reason => controller.abort(reason),
      cleanup: () => undefined,
    };
  }
  if (parentSignal.aborted) controller.abort(parentSignal.reason);
  const abortFromParent = () => controller.abort(parentSignal.reason);
  parentSignal.addEventListener('abort', abortFromParent, { once: true });
  return {
    signal: controller.signal,
    abort: reason => controller.abort(reason),
    cleanup: () => parentSignal.removeEventListener('abort', abortFromParent),
  };
}

type AgentAttemptRequest<T> = (signal: AbortSignal, resetIdle: () => void) => Promise<T>;

async function runAttemptWithTimeout<T>(
  request: AgentAttemptRequest<T>,
  parentSignal: AbortSignal | undefined,
  timeoutMs: number,
  idle = false,
): Promise<T> {
  const attempt = createAttemptSignal(parentSignal);
  const timeoutError = new AgentRequestTimeoutError(timeoutMs);
  let timeoutId: number | undefined;
  let rejectTimeout: ((error: Error) => void) | undefined;
  const armTimeout = () => {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => {
      if (!attempt.signal.aborted) attempt.abort(timeoutError);
      rejectTimeout?.(timeoutError);
    }, timeoutMs);
  };
  const timeoutPromise = new Promise<never>((_, reject) => {
    rejectTimeout = reject;
    armTimeout();
  });
  try {
    return await Promise.race([request(attempt.signal, idle ? armTimeout : () => undefined), timeoutPromise]);
  } catch (err) {
    if (attempt.signal.reason instanceof AgentRequestTimeoutError || err instanceof AgentRequestTimeoutError) {
      throw timeoutError;
    }
    throw err;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    attempt.cleanup();
  }
}

async function runAgentRequestWithRetry<T>(
  request: AgentAttemptRequest<T>,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  retryHooks?: Pick<StreamAgentCallbacks, 'onRetry' | 'onResetAttempt'> & { idle?: boolean },
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= AGENT_GPT_REQUEST_MAX_ATTEMPTS; attempt++) {
    if (signal?.aborted) throw new DOMException(t('agent.chatLog.abortReason'), 'AbortError');
    try {
      return await runAttemptWithTimeout(request, signal, timeoutMs, retryHooks?.idle === true);
    } catch (err) {
      if (signal?.aborted) throw err;
      const normalized = normalizeStreamError(err);
      lastError = normalized;
      if (attempt >= AGENT_GPT_REQUEST_MAX_ATTEMPTS || !isRetryableAgentError(err)) {
        throw normalized;
      }
      retryHooks?.onResetAttempt?.();
      retryHooks?.onRetry?.(attempt + 1, AGENT_GPT_REQUEST_MAX_ATTEMPTS, normalized);
    }
  }
  throw lastError || new Error(t('agent.errors.modelRequestFailed'));
}

async function readHttpError(response: Response): Promise<Error> {
  let detail = '';
  try {
    detail = await response.text();
  } catch {
    // ignore
  }
  if (detail) {
    try {
      const parsed = JSON.parse(detail);
      const message = parsed?.error?.message || parsed?.error || parsed?.message;
      if (typeof message === 'string' && message.length > 0) {
        return new Error(`${response.status} ${response.statusText}: ${message}`);
      }
    } catch {
      // ignore
    }
  }
  return new Error(`${response.status} ${response.statusText}${detail ? `: ${detail.slice(0, 500)}` : ''}`);
}

function isRetryableAgentError(error: unknown): boolean {
  if (error instanceof AgentRequestTimeoutError) return true;
  if (!(error instanceof Error)) return false;
  const lower = error.message.toLowerCase();
  return [
    '408',
    '409',
    '425',
    '429',
    '500',
    '502',
    '503',
    '504',
    'failed to fetch',
    'network',
    'load failed',
    'econnreset',
    'terminated',
    'timeout',
    'timed out',
    '超时',
    '超过',
    'rate limit',
    'temporarily',
    'overloaded',
  ].some(keyword => lower.includes(keyword));
}

function normalizeStreamError(error: unknown): Error {
  if (error instanceof AgentRequestTimeoutError) {
    return new Error(t('agent.errors.requestFailedRetry', { message: error.message, attempts: AGENT_GPT_REQUEST_MAX_ATTEMPTS }));
  }
  if (error instanceof Error) {
    const lower = error.message.toLowerCase();
    if (
      lower.includes('failed to fetch')
      || lower.includes('network')
      || lower.includes('load failed')
      || lower.includes('econnreset')
      || lower.includes('terminated')
    ) {
      return new Error(t('agent.errors.networkRetryFailed', { attempts: AGENT_GPT_REQUEST_MAX_ATTEMPTS }));
    }
    return error;
  }
  return new Error(String(error));
}
