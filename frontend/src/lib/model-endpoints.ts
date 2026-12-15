'use client';

import {
  getDefaultTextModel,
  getTextModelById,
  loadRegistry,
  type ProviderProtocol,
  type TextDefaultTask,
  type TextModelConfig,
} from '@/lib/nova-models';
import type { TextProviderProtocol } from '@/lib/nova-text-protocol';
import { resolveAgentReasoningEffort, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';
import { t } from '@/lib/i18n';

function trimTrailingSlashes(value: string): string {
  return String(value || '').trim().replace(/\/+$/, '');
}

function ensureOpenAiBaseUrl(baseUrl: string): string {
  const normalized = trimTrailingSlashes(baseUrl);
  if (!normalized) return '';
  return normalized.endsWith('/v1') ? normalized.slice(0, -3) : normalized;
}

function ensureGoogleBaseUrl(baseUrl: string): string {
  const normalized = trimTrailingSlashes(baseUrl);
  if (!normalized) return '';
  return normalized.endsWith('/v1beta') ? normalized.slice(0, -7) : normalized;
}

export function normalizeModelBaseUrl(protocol: ProviderProtocol, baseUrl: string): string {
  if (protocol === 'google') return ensureGoogleBaseUrl(baseUrl);
  // doubao（ark）允许填 /api、/api/v3、/api/plan/v3 任意一级，版本路径由后端统一归一
  if (protocol === 'doubao') return trimTrailingSlashes(baseUrl);
  // alibaba-dashscope 自己拼 /api/v1/services/...，不要附加 /v1
  if (protocol === 'alibaba-dashscope') return trimTrailingSlashes(baseUrl);
  return ensureOpenAiBaseUrl(baseUrl);
}

export function normalizeTextModelBaseUrl(protocol: TextProviderProtocol, baseUrl: string): string {
  return protocol === 'google-gemini'
    ? ensureGoogleBaseUrl(baseUrl)
    : ensureOpenAiBaseUrl(baseUrl);
}

export function buildResponsesApiUrl(baseUrl: string): string {
  return `${ensureOpenAiBaseUrl(baseUrl)}/v1/responses`;
}

export function buildGeminiStreamGenerateContentUrl(baseUrl: string, modelId: string): string {
  return `${ensureGoogleBaseUrl(baseUrl)}/v1beta/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`;
}

export function getConfiguredTextModel(modelId: string): TextModelConfig | undefined {
  const registry = loadRegistry();
  return getTextModelById(registry, modelId);
}

export function getDefaultConfiguredTextModel(task: TextDefaultTask): TextModelConfig | undefined {
  const registry = loadRegistry();
  return getDefaultTextModel(registry, task);
}

/** 未单独设置时各文本任务沿用的内置档位（与改造前各客户端硬编码一致） */
export const TASK_REASONING_FALLBACKS: Partial<Record<TextDefaultTask, AgentReasoningEffort>> = {
  reversePrompt: 'high',
  agent: 'medium',
  promptOptimize: 'low',
  layoutSpec: 'low',
  imageDescribe: 'low',
  sliceDecomposition: 'medium',
  sliceReconstruct: 'high',
  videoUnderstanding: 'low',
};

/**
 * 按任务解析实际生效的思考程度：优先注册表里为该任务保存的档位，其次内置默认档位；
 * 再按模型实际支持的能力折算。模型不支持思考时返回 undefined，调用方不应发送思考参数。
 */
export function resolveTaskReasoningEffort(
  task: TextDefaultTask,
  protocol: TextProviderProtocol,
  modelId: string,
  configured?: readonly AgentReasoningEffort[],
): AgentReasoningEffort | undefined {
  const stored = loadRegistry().defaults.reasoningEfforts?.[task];
  const wanted = stored ?? TASK_REASONING_FALLBACKS[task] ?? 'medium';
  return resolveAgentReasoningEffort(protocol, modelId, wanted, configured);
}

export function requireDefaultConfiguredTextModel(task: TextDefaultTask): TextModelConfig {
  const configured = getDefaultConfiguredTextModel(task);
  if (!configured?.apiKey || !configured.baseUrl || !configured.modelId) {
    throw new Error(t('errors.configureDefaultTextModel'));
  }
  return configured;
}
