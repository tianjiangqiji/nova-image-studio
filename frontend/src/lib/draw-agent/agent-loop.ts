// 绘图 Agent 的一轮对话循环。
//
// 结构对齐 web-agent：固定前缀（系统提示 + 画布状态）每步重建 → 请求模型 →
// 执行工具 → 把结果作为 tool 消息回传 → 直到没有工具调用、或 finish、或步数用尽。
// 上下文管理用真实 usage 计量，越过阈值就让模型自己写摘要折叠早期消息。

import type { NovaAgentRequestMessage, NovaAgentUsage, NovaAgentToolDef } from '@/lib/nova-agent-protocol';
import {
  buildNovaAgentRequestBody,
  getNovaAgentUsage,
  postNovaProxyText,
  supportsReasoningSummary,
} from '@/lib/nova-agent-protocol';
import { readNovaAgentStream, type NovaAgentPhase } from '@/lib/nova-agent-stream';
import { isRetryableAgentError } from '@/lib/stream-reliability';
import type { TextModelConfig } from '@/lib/nova-models';
import type { DrawArtifact, DrawChatMessage, DrawStopReason, DrawToolCall, DrawToolResult } from './types';
import { buildDrawSystemPrompt, COMPACTION_SYSTEM_PROMPT } from './prompts';
import { getDrawToolDefs, runDrawTool } from './tools';
import { extractSvg, validateSvg } from './svg-doc';

export const MAX_DRAW_STEPS = 16;
/** 与 web-agent 一致的上下文阈值：到 WARN 折叠一次，到 REFUSE 强制折叠。 */
export const CONTEXT_WARN_TOKENS = 140_000;
export const CONTEXT_REFUSE_TOKENS = 175_000;

let messageSeq = 0;
function nextId(prefix: string): string {
  messageSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${messageSeq.toString(36)}`;
}

export function createDrawMessage(
  role: DrawChatMessage['role'],
  patch: Omit<Partial<DrawChatMessage>, 'id' | 'role' | 'createdAt'> = {},
): DrawChatMessage {
  return { id: nextId(role), role, createdAt: new Date().toISOString(), ...patch };
}

export type DrawAgentEvent =
  | { type: 'phase'; phase: NovaAgentPhase }
  | { type: 'reasoning'; delta: string }
  | { type: 'text'; delta: string }
  | { type: 'message'; message: DrawChatMessage }
  | { type: 'tool-start'; callId: string; name: string }
  /** 工具参数还在流式到达，UI 用半截参数做实时预览 */
  | { type: 'tool-args'; callId: string; name: string; argumentsJson: string }
  | { type: 'tool-result'; result: DrawToolResult }
  | { type: 'artifact'; artifact: DrawArtifact }
  | { type: 'usage'; usage: NovaAgentUsage }
  | { type: 'compaction'; summary: string; messageCount: number }
  | { type: 'ask'; question: string; options: string[] }
  | { type: 'finished'; message: string }
  | { type: 'error'; error: string };

export interface DrawAgentTurnOptions {
  model: TextModelConfig;
  artifact: DrawArtifact;
  history: DrawChatMessage[];
  userText: string;
  signal?: AbortSignal;
  maxSteps?: number;
  onEvent?: (event: DrawAgentEvent) => void;
}

export interface DrawAgentTurnResult {
  messages: DrawChatMessage[];
  artifact: DrawArtifact;
  reason: DrawStopReason;
  usage: NovaAgentUsage | null;
  finishMessage?: string;
}

function toRequestMessages(systemPrompt: string, history: DrawChatMessage[]): NovaAgentRequestMessage[] {
  const messages: NovaAgentRequestMessage[] = [
    { role: 'system', content: [{ type: 'text', text: systemPrompt }] },
  ];
  for (const message of history) {
    if (message.role === 'user') {
      messages.push({ role: 'user', content: [{ type: 'text', text: message.text ?? '' }] });
      continue;
    }
    if (message.role === 'compaction') {
      messages.push({
        role: 'user',
        content: [{ type: 'text', text: `[早前对话摘要，按此继续]\n${message.compaction?.summary ?? ''}` }],
      });
      continue;
    }
    if (message.role === 'assistant') {
      const parts: NovaAgentRequestMessage['content'] = [];
      if (message.text?.trim()) parts.push({ type: 'text', text: message.text });
      for (const call of message.toolCalls ?? []) {
        parts.push({ type: 'tool_call', callId: call.callId, name: call.name, argumentsJson: call.argumentsJson });
      }
      if (parts.length) messages.push({ role: 'assistant', content: parts });
      continue;
    }
    const parts: NovaAgentRequestMessage['content'] = [];
    for (const result of message.toolResults ?? []) {
      parts.push({ type: 'tool_result', callId: result.callId, name: result.name, output: result.output });
    }
    if (parts.length) messages.push({ role: 'tool', content: parts });
  }
  return messages;
}

function renderTranscript(messages: DrawChatMessage[]): string {
  const lines: string[] = [];
  for (const message of messages) {
    if (message.role === 'user') lines.push(`[用户] ${message.text ?? ''}`);
    else if (message.role === 'compaction') lines.push(`[早期摘要] ${message.compaction?.summary ?? ''}`);
    else if (message.role === 'assistant') {
      if (message.text?.trim()) lines.push(`[助手] ${message.text.trim()}`);
      for (const call of message.toolCalls ?? []) {
        lines.push(`[工具调用] ${call.name}(${truncate(call.argumentsJson, 300)})`);
      }
    } else {
      for (const result of message.toolResults ?? []) {
        lines.push(`[工具结果] ${result.name}: ${truncate(result.output, 400)}`);
      }
    }
  }
  return lines.join('\n');
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}…（截断 ${text.length - max} 字）`;
}

function estimateTokens(messages: NovaAgentRequestMessage[]): number {
  const chars = JSON.stringify(messages).length;
  // 中英混排大致 2.5 字符/token，保守取小值以免低估。
  return Math.ceil(chars / 2.5);
}

interface ModelReply {
  text: string;
  reasoning: string;
  toolCalls: DrawToolCall[];
  usage: NovaAgentUsage | null;
}

interface RequestOptions {
  model: TextModelConfig;
  messages: NovaAgentRequestMessage[];
  tools?: NovaAgentToolDef[];
  signal?: AbortSignal;
  onEvent?: (event: DrawAgentEvent) => void;
}

async function requestOnce(options: RequestOptions): Promise<ModelReply> {
  const { model, messages, tools: toolDefs, signal, onEvent } = options;
  onEvent?.({ type: 'phase', phase: 'created' });
  const body = buildNovaAgentRequestBody({
    protocol: model.protocol,
    model: model.modelId,
    stream: true,
    messages,
    tools: toolDefs,
    reasoningSummary: supportsReasoningSummary(model.protocol) ? true : undefined,
  });
  const response = await postNovaProxyText({
    protocol: model.protocol,
    baseUrl: model.baseUrl,
    apiKey: model.apiKey,
    model: model.modelId,
    stream: true,
    requestBody: body,
    signal,
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`模型请求失败 HTTP ${response.status}${detail ? `：${detail.slice(0, 300)}` : ''}`);
  }
  const streamed = await readNovaAgentStream(response, model.protocol, signal, {
    onPhase: (phase) => onEvent?.({ type: 'phase', phase }),
    onReasoningDelta: (delta) => onEvent?.({ type: 'reasoning', delta }),
    onText: (delta) => onEvent?.({ type: 'text', delta }),
    onToolArgsDelta: (call) => onEvent?.({
      type: 'tool-args',
      callId: call.callId,
      name: call.name,
      argumentsJson: call.argumentsJson,
    }),
  });
  return {
    text: streamed.text,
    reasoning: streamed.reasoning,
    toolCalls: streamed.toolCalls.map((call) => ({
      callId: call.callId,
      name: call.name,
      argumentsJson: call.argumentsJson,
    })),
    usage: getNovaAgentUsage(streamed.finalPayload) ?? streamed.usage ?? null,
  };
}

async function requestWithRetry(options: RequestOptions): Promise<ModelReply> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt < 2) {
    attempt += 1;
    try {
      return await requestOnce(options);
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted || !isRetryableAgentError(error) || attempt >= 2) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function compactConversation(params: {
  model: TextModelConfig;
  systemPrompt: string;
  messages: DrawChatMessage[];
  signal?: AbortSignal;
  onEvent?: (event: DrawAgentEvent) => void;
}): Promise<DrawChatMessage | null> {
  const { model, systemPrompt, messages, signal, onEvent } = params;
  const keep = 4;
  if (messages.length <= keep + 2) return null;
  const head = messages.slice(0, messages.length - keep);
  const transcript = renderTranscript(head);
  const requestMessages: NovaAgentRequestMessage[] = [
    { role: 'system', content: [{ type: 'text', text: COMPACTION_SYSTEM_PROMPT }] },
    { role: 'system', content: [{ type: 'text', text: systemPrompt }] },
    { role: 'user', content: [{ type: 'text', text: transcript }] },
  ];
  try {
    const reply = await requestWithRetry({ model, messages: requestMessages, signal, onEvent });
    const summary = reply.text.trim();
    if (!summary) return null;
    onEvent?.({ type: 'compaction', summary, messageCount: head.length });
    return createDrawMessage('compaction', { compaction: { summary, messageCount: head.length } });
  } catch {
    return null;
  }
}

export async function runDrawAgentTurn(options: DrawAgentTurnOptions): Promise<DrawAgentTurnResult> {
  const maxSteps = options.maxSteps ?? MAX_DRAW_STEPS;
  const onEvent = options.onEvent;
  let artifact = options.artifact;
  let history = [...options.history];
  let pending: DrawChatMessage[] = [];
  let usage: NovaAgentUsage | null = null;
  let reason: DrawStopReason = 'max-steps';
  let finishMessage: string | undefined;

  const emit = (event: DrawAgentEvent) => onEvent?.(event);
  const push = (message: DrawChatMessage) => {
    pending.push(message);
    emit({ type: 'message', message });
  };

  push(createDrawMessage('user', { text: options.userText }));

  for (let step = 0; step < maxSteps; step += 1) {
    if (options.signal?.aborted) {
      reason = 'aborted';
      break;
    }
    const systemPrompt = buildDrawSystemPrompt({
      mode: artifact.mode,
      motion: artifact.motion,
      canvas: artifact.canvas,
      artifact,
    });
    const requestMessages = toRequestMessages(systemPrompt, [...history, ...pending]);
    let reply: ModelReply;
    try {
      reply = await requestWithRetry({
        model: options.model,
        messages: requestMessages,
        tools: getDrawToolDefs(artifact.mode),
        signal: options.signal,
        onEvent,
      });
    } catch (error) {
      if (options.signal?.aborted) {
        reason = 'aborted';
      } else {
        emit({ type: 'error', error: error instanceof Error ? error.message : String(error) });
        reason = 'done';
      }
      break;
    }

    if (reply.usage) {
      usage = reply.usage;
      emit({ type: 'usage', usage: reply.usage });
    }

    const assistant = createDrawMessage('assistant', {
      text: reply.text,
      reasoning: reply.reasoning,
      toolCalls: reply.toolCalls,
    });
    push(assistant);

    if (!reply.toolCalls.length) {
      // 有的模型会无视工具直接贴源码，这里兜一层：校验通过就收下。
      if (artifact.mode === 'svg') {
        const candidate = extractSvg(reply.text);
        if (candidate && validateSvg(candidate, artifact.canvas).ok) {
          artifact = { ...artifact, svg: candidate, updatedAt: new Date().toISOString() };
          emit({ type: 'artifact', artifact });
        }
      }
      reason = 'done';
      break;
    }

    const results: DrawToolResult[] = [];
    let finished: string | undefined;
    for (const call of reply.toolCalls) {
      if (options.signal?.aborted) break;
      emit({ type: 'tool-start', callId: call.callId, name: call.name });
      const outcome = runDrawTool(call.name, call.argumentsJson, artifact);
      if (outcome.artifact) {
        artifact = outcome.artifact;
        emit({ type: 'artifact', artifact });
      }
      const result: DrawToolResult = {
        callId: call.callId,
        name: call.name,
        output: outcome.output,
        ok: outcome.ok,
        summary: outcome.summary,
      };
      results.push(result);
      emit({ type: 'tool-result', result });
      if (outcome.finish) finished = outcome.finish;
      if (outcome.ask) emit({ type: 'ask', question: outcome.ask.question, options: outcome.ask.options });
    }
    push(createDrawMessage('tool', { toolResults: results }));

    if (finished !== undefined) {
      finishMessage = finished;
      emit({ type: 'finished', message: finished });
      reason = 'done';
      break;
    }

    const inputTokens = usage?.inputTokens ?? estimateTokens(requestMessages);
    if (inputTokens >= CONTEXT_WARN_TOKENS) {
      const merged = [...history, ...pending];
      const compacted = await compactConversation({
        model: options.model,
        systemPrompt,
        messages: merged,
        signal: options.signal,
        onEvent,
      });
      if (compacted) {
        history = [compacted, ...merged.slice(-4)];
        pending = [];
      } else if (inputTokens >= CONTEXT_REFUSE_TOKENS) {
        reason = 'context-full';
        break;
      }
    }
  }

  return {
    messages: pending,
    artifact,
    reason,
    usage,
    finishMessage,
  };
}
