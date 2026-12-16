'use client';

import { getLocale } from '@/lib/i18n';
import { AGENT_REASONING_EFFORTS, getAgentReasoningEfforts, normalizeReasoningEfforts, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';
import {
  getTextProviderDescription,
  isTextProviderProtocol,
  type TextProviderProtocol,
} from '@/lib/nova-text-protocol';
import {
  ensureProviders,
  guessTextProtocol,
  imageProtocolForKind,
  inferImagePreset,
  migrateLegacyProviders,
  normalizeProviderBaseUrl,
  type ProviderConfig,
  type ProviderModelEntry,
} from '@/lib/provider-registry';

export type ProviderProtocol = 'google' | 'openai' | 'grok' | 'doubao' | 'alibaba-dashscope';
export type ImageOutputSize = '512' | '1K' | '2K' | '4K' | '8K';
export type BuiltinImagePresetId =
  | 'gemini-2.5-flash-image'
  | 'gemini-3-pro-image-preview'
  | 'gemini-3.1-flash-image-preview'
  | 'gemini-3.1-flash-lite-image'
  | 'gemini-nano-banana-3'
  | 'antigravity-gemini-image'
  | 'gpt-image-2'
  | 'gpt-image-2.6'
  | 'gpt-image-2.6-sunburst'
  | 'gpt-image-2.6-pro'
  | 'grok-imagine-image'
  | 'grok-imagine-image-quality'
  | 'grok-imagine-image-edit'
  | 'doubao-seedream'
  | 'alibaba-qwen-image'
  | 'alibaba-wan-image';

export interface ImageModelConfig {
  id: string;
  protocol: ProviderProtocol;
  name: string;
  modelId: string;
  apiKey: string;
  baseUrl: string;
  builtinPreset: BuiltinImagePresetId;
  maxRefImages: number;
  maxOutputSize: ImageOutputSize;
  supportsAdvancedParams: boolean;
  omitResponseFormat?: boolean;
}

export interface TextModelConfig {
  id: string;
  protocol: TextProviderProtocol;
  name: string;
  modelId: string;
  apiKey: string;
  baseUrl: string;
  note?: string;
  reasoningEfforts?: AgentReasoningEffort[];
}

export interface BuiltinImagePreset {
  id: BuiltinImagePresetId;
  protocol: ProviderProtocol;
  name: string;
  modelId: string;
  baseUrl: string;
  maxRefImages: number;
  maxOutputSize: ImageOutputSize;
  supportsAdvancedParams: boolean;
  omitResponseFormat?: boolean;
}

export interface DefaultModels {
  textToImage: string;
  imageToImage: string;
  reversePrompt: string;
  agent: string;
  promptOptimize: string;
  /** 构图规范的 AI 生成 */
  layoutSpec: string;
  imageDescribe: string;
  /** 图片切图的 AI 拆图（视觉定位切片与背景候选） */
  sliceDecomposition: string;
  /** 网页复刻 agent（多轮工具调用生成 HTML/CSS/JS） */
  sliceReconstruct: string;
  /** 视频理解：Agent 上传视频后由独立的视频理解模型分析 */
  videoUnderstanding: string;
  /**
   * 切图的图片编辑能力（AI 透明化、背景补齐）。
   * 与 textToImage / imageToImage 分开配置，因为这两项要求上游支持
   * 带 mask 的 /v1/images/edits，只有 openai 协议的模型满足（见 isSliceCapableImageModel）。
   */
  sliceImageEdit: string;
  /** 各文本任务单独的思考程度；未设置的沿用各客户端内置的默认档位 */
  reasoningEfforts?: Partial<Record<TextDefaultTask, AgentReasoningEffort>>;
}

/** 文本类默认模型的 task key。 */
export type TextDefaultTask = keyof Pick<
  DefaultModels,
  'reversePrompt' | 'agent' | 'promptOptimize' | 'layoutSpec' | 'imageDescribe' | 'sliceDecomposition' | 'sliceReconstruct' | 'videoUnderstanding'
>;

const REASONING_EFFORT_VALUES = AGENT_REASONING_EFFORTS;

/** 只保留合法任务键与合法档位；空对象视为未设置 */
function sanitizeReasoningEfforts(raw: unknown): NonNullable<DefaultModels['reasoningEfforts']> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const next: NonNullable<DefaultModels['reasoningEfforts']> = {};
  for (const task of TEXT_DEFAULT_TASKS) {
    const value = (raw as Record<string, unknown>)[task];
    if (typeof value === 'string' && (REASONING_EFFORT_VALUES as readonly string[]).includes(value)) {
      next[task] = value as (typeof REASONING_EFFORT_VALUES)[number];
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

const TEXT_DEFAULT_TASKS: TextDefaultTask[] = [
  'reversePrompt',
  'agent',
  'promptOptimize',
  'layoutSpec',
  'imageDescribe',
  'sliceDecomposition',
  'sliceReconstruct',
  'videoUnderstanding',
];

export interface NovaModelRegistry {
  providers?: ProviderConfig[];
  imageModels: ImageModelConfig[];
  textModels: TextModelConfig[];
  defaults: DefaultModels;
}

const REGISTRY_KEY = 'nova-model-registry';
const BUILTIN_DEFAULTS_REVISION_KEY = 'nova-builtin-defaults-revision';
const BUILTIN_DEFAULTS_REVISION = '2026-12-16-sunburst-deepseek-flash-low';

/** 注册表更新事件：saveRegistry 派发，useModelRegistrySync 订阅（保存后免刷新） */
export const MODEL_REGISTRY_UPDATED_EVENT = 'nova-model-registry-updated';

export const BUILTIN_IMAGE_PRESETS: Record<BuiltinImagePresetId, BuiltinImagePreset> = {
  'gemini-2.5-flash-image': {
    id: 'gemini-2.5-flash-image',
    protocol: 'google',
    name: 'Banana',
    modelId: 'gemini-2.5-flash-image',
    baseUrl: 'https://generativelanguage.googleapis.com',
    maxRefImages: 3,
    maxOutputSize: '1K',
    supportsAdvancedParams: false,
  },
  'gemini-3-pro-image-preview': {
    id: 'gemini-3-pro-image-preview',
    protocol: 'google',
    name: 'Banana Pro',
    modelId: 'gemini-3-pro-image-preview',
    baseUrl: 'https://generativelanguage.googleapis.com',
    maxRefImages: 14,
    maxOutputSize: '4K',
    supportsAdvancedParams: false,
  },
  'gemini-3.1-flash-image-preview': {
    id: 'gemini-3.1-flash-image-preview',
    protocol: 'google',
    name: 'Banana 2',
    modelId: 'gemini-3.1-flash-image-preview',
    baseUrl: 'https://generativelanguage.googleapis.com',
    maxRefImages: 14,
    maxOutputSize: '4K',
    supportsAdvancedParams: false,
  },
  'gemini-3.1-flash-lite-image': {
    id: 'gemini-3.1-flash-lite-image',
    protocol: 'google',
    name: 'Banana 2 Lite',
    modelId: 'gemini-3.1-flash-lite-image',
    baseUrl: 'https://generativelanguage.googleapis.com',
    maxRefImages: 14,
    maxOutputSize: '1K',
    supportsAdvancedParams: false,
  },
  'gemini-nano-banana-3': {
    id: 'gemini-nano-banana-3',
    protocol: 'google',
    name: 'Banana 3',
    modelId: 'gemini-nano-banana-3',
    baseUrl: 'https://generativelanguage.googleapis.com',
    maxRefImages: 14,
    maxOutputSize: '8K',
    supportsAdvancedParams: true,
  },
  'antigravity-gemini-image': {
    id: 'antigravity-gemini-image',
    protocol: 'openai',
    name: 'Antigravity Gemini',
    modelId: 'gemini-3-pro-image-preview',
    baseUrl: '',
    maxRefImages: 14,
    maxOutputSize: '4K',
    supportsAdvancedParams: false,
  },
  'gpt-image-2': {
    id: 'gpt-image-2',
    protocol: 'openai',
    name: 'GPT Image 2',
    modelId: 'gpt-image-2',
    baseUrl: 'https://api.openai.com',
    maxRefImages: 16,
    maxOutputSize: '4K',
    supportsAdvancedParams: true,
  },
  'gpt-image-2.6': {
    id: 'gpt-image-2.6', protocol: 'openai', name: 'GPT Image 2.6',
    modelId: 'gpt-image-2.6-flare', baseUrl: '',
    maxRefImages: 6, maxOutputSize: '4K', supportsAdvancedParams: true,
  },
  'gpt-image-2.6-pro': {
    id: 'gpt-image-2.6-pro', protocol: 'openai', name: 'GPT Image 2.6 Pro',
    modelId: 'gpt-image-2.6-sunburst-pro', baseUrl: '',
    maxRefImages: 16, maxOutputSize: '4K', supportsAdvancedParams: true,
  },
  'gpt-image-2.6-sunburst': {
    id: 'gpt-image-2.6-sunburst', protocol: 'openai', name: 'GPT Image 2.6 Sunburst',
    modelId: 'gpt-image-2.6-sunburst', baseUrl: 'https://api.openai.com',
    maxRefImages: 16, maxOutputSize: '4K', supportsAdvancedParams: true,
  },
  'grok-imagine-image': {
    id: 'grok-imagine-image',
    protocol: 'grok',
    name: 'Grok Imagine',
    modelId: 'grok-imagine-image',
    baseUrl: 'https://api.x.ai',
    maxRefImages: 0,
    maxOutputSize: '1K',
    supportsAdvancedParams: false,
  },
  'grok-imagine-image-quality': {
    id: 'grok-imagine-image-quality',
    protocol: 'grok',
    name: 'Grok Imagine Quality',
    modelId: 'grok-imagine-image-quality',
    baseUrl: 'https://api.x.ai',
    maxRefImages: 0,
    maxOutputSize: '2K',
    supportsAdvancedParams: false,
  },
  'grok-imagine-image-edit': {
    id: 'grok-imagine-image-edit',
    protocol: 'grok',
    name: 'Grok Imagine Edit',
    modelId: 'grok-imagine-image-edit',
    baseUrl: 'https://api.x.ai',
    maxRefImages: 3,
    maxOutputSize: '2K',
    supportsAdvancedParams: false,
  },
  'doubao-seedream': {
    id: 'doubao-seedream',
    protocol: 'doubao',
    name: 'Seedream（豆包）',
    modelId: 'doubao-seedream-5.0-lite',
    baseUrl: 'https://ark.cn-beijing.volces.com/api',
    maxRefImages: 14,
    maxOutputSize: '4K',
    supportsAdvancedParams: false,
  },
  'alibaba-qwen-image': {
    id: 'alibaba-qwen-image',
    protocol: 'alibaba-dashscope',
    name: 'Qwen Image 3.0 Pro（阿里）',
    modelId: 'qwen-image-3.0-pro',
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com',
    maxRefImages: 3,
    maxOutputSize: '2K',
    supportsAdvancedParams: false,
  },
  'alibaba-wan-image': {
    id: 'alibaba-wan-image',
    protocol: 'alibaba-dashscope',
    name: '万相 Wan2.7 Image（阿里）',
    modelId: 'wan2.7-image',
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com',
    maxRefImages: 9,
    maxOutputSize: '2K',
    supportsAdvancedParams: false,
  },
};

export const BUILTIN_IMAGE_PRESET_OPTIONS = Object.values(BUILTIN_IMAGE_PRESETS).map((preset) => ({
  value: preset.id,
  label: preset.name,
}));

const EN_BUILTIN_IMAGE_PRESET_NAMES: Partial<Record<BuiltinImagePresetId, string>> = {
  'doubao-seedream': 'Seedream (Doubao)',
  'alibaba-qwen-image': 'Qwen Image 3.0 Pro (Alibaba)',
  'alibaba-wan-image': 'Wan2.7 Image (Alibaba)',
};

export function getBuiltinImagePresetOptions() {
  const isEn = getLocale() === 'en';
  return Object.values(BUILTIN_IMAGE_PRESETS).map((preset) => ({
    value: preset.id,
    label: (isEn && EN_BUILTIN_IMAGE_PRESET_NAMES[preset.id]) || preset.name,
  }));
}

export const DEFAULT_TEXT_MODEL_TEMPLATES = [
  {
    protocol: 'openai-responses' as const,
    name: 'GPT 5.4 Mini',
    modelId: 'gpt-5.4-mini',
    baseUrl: 'https://api.openai.com',
    note: getTextProviderDescription('openai-responses'),
  },
  {
    protocol: 'google-gemini' as const,
    name: 'Gemini 2.5 Flash',
    modelId: 'gemini-2.5-flash',
    baseUrl: 'https://generativelanguage.googleapis.com',
    note: getTextProviderDescription('google-gemini'),
  },
  {
    protocol: 'anthropic-messages' as const,
    name: 'Claude Sonnet',
    modelId: 'claude-sonnet-4-20250514',
    baseUrl: 'https://api.anthropic.com',
    note: getTextProviderDescription('anthropic-messages'),
  },
  {
    protocol: 'openai-chat-completions' as const,
    name: 'OpenAI Compatible Chat',
    modelId: 'gpt-4o-mini',
    baseUrl: 'https://api.openai.com',
    note: getTextProviderDescription('openai-chat-completions'),
  },
];

export function getDefaultTextModelTemplate(protocol: TextProviderProtocol) {
  const found = DEFAULT_TEXT_MODEL_TEMPLATES.find((item) => item.protocol === protocol) || DEFAULT_TEXT_MODEL_TEMPLATES[0];
  return {
    ...found,
    note: getTextProviderDescription(found.protocol),
  };
}

export const DEFAULT_DEFAULTS: DefaultModels = {
  textToImage: '',
  imageToImage: '',
  reversePrompt: '',
  agent: '',
  promptOptimize: '',
  layoutSpec: '',
  imageDescribe: '',
  sliceDecomposition: '',
  sliceReconstruct: '',
  videoUnderstanding: '',
  sliceImageEdit: '',
};

function isProviderProtocol(value: unknown): value is ProviderProtocol {
  return value === 'google' || value === 'openai' || value === 'grok' || value === 'doubao' || value === 'alibaba-dashscope';
}

function isBuiltinImagePresetId(value: unknown): value is BuiltinImagePresetId {
  return typeof value === 'string' && value in BUILTIN_IMAGE_PRESETS;
}

function normalizeImageOutputSize(value: unknown, fallback: ImageOutputSize): ImageOutputSize {
  return value === '512' || value === '1K' || value === '2K' || value === '4K' || value === '8K'
    ? value
    : fallback;
}

function inferBuiltinPresetId(raw: Partial<ImageModelConfig>): BuiltinImagePresetId {
  const candidate = raw.builtinPreset || raw.id || raw.modelId;
  if (isBuiltinImagePresetId(candidate)) return candidate;
  const rawModelId = String(raw.modelId || '');
  if (/^(?:gemini-)?nano-banana-3/i.test(rawModelId)) return 'gemini-nano-banana-3';
  const protocol = String(raw.protocol || '').trim();
  if (protocol === 'google') return 'gemini-3-pro-image-preview';
  if (protocol === 'grok') return 'grok-imagine-image';
  if (protocol === 'doubao') return 'doubao-seedream';
  if (protocol === 'alibaba-dashscope') return 'alibaba-qwen-image';
  return 'gpt-image-2';
}

function normalizeImageModelConfig(raw: Partial<ImageModelConfig>): ImageModelConfig | null {
  const presetId = inferBuiltinPresetId(raw);
  const preset = BUILTIN_IMAGE_PRESETS[presetId];
  const id = String(raw.id || '').trim();
  if (!id) return null;

  const protocol = isProviderProtocol(raw.protocol) ? raw.protocol : preset.protocol;
  const normalizedMaxOutputSize = normalizeImageOutputSize(raw.maxOutputSize, preset.maxOutputSize);
  const maxOutputSize: ImageOutputSize = presetId === 'doubao-seedream' && normalizedMaxOutputSize !== '4K'
    ? '2K'
    : normalizedMaxOutputSize;
  return {
    id,
    protocol,
    name: String(raw.name || '').trim(),
    modelId: String(raw.modelId || '').trim(),
    apiKey: String(raw.apiKey || '').trim(),
    baseUrl: String(raw.baseUrl || preset.baseUrl).trim(),
    builtinPreset: presetId,
    // 历史 bug 自愈：这三个预设曾写入错误的默认上限（qwen/wan=0、seedream=6），
    // 已存入 localStorage 的记录会被锁死在旧值，这里在加载时还原为预设的官方上限
    maxRefImages: (() => {
      const stored = Number(raw.maxRefImages);
      const buggyDefault =
        (presetId === 'alibaba-qwen-image' || presetId === 'alibaba-wan-image') ? 0
        : presetId === 'doubao-seedream' ? 6
        : null;
      if (buggyDefault !== null && stored === buggyDefault) {
        return preset.maxRefImages;
      }
      return Number.isFinite(raw.maxRefImages) && stored >= 0
        ? Math.max(0, Math.floor(stored))
        : preset.maxRefImages;
    })(),
    maxOutputSize,
    supportsAdvancedParams: (protocol === 'openai'
      || presetId === 'gemini-nano-banana-3'
      || /^(?:gemini-)?nano-banana-3/i.test(String(raw.modelId || '')))
      ? (typeof raw.supportsAdvancedParams === 'boolean' ? raw.supportsAdvancedParams : preset.supportsAdvancedParams)
      : false,
    ...(raw.omitResponseFormat === true ? { omitResponseFormat: true } : {}),
  };
}

function normalizeTextModelConfig(raw: Partial<TextModelConfig>): TextModelConfig | null {
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const protocol = isTextProviderProtocol(raw.protocol) ? raw.protocol : 'openai-responses';
  const template = getDefaultTextModelTemplate(protocol);
  return {
    id,
    protocol,
    name: String(raw.name || '').trim(),
    modelId: String(raw.modelId || '').trim(),
    apiKey: String(raw.apiKey || '').trim(),
    baseUrl: String(raw.baseUrl || template.baseUrl).trim(),
    note: typeof raw.note === 'string' ? raw.note : (template.note || getTextProviderDescription(protocol)),
    reasoningEfforts: [...getAgentReasoningEfforts(protocol, String(raw.modelId || ''), Array.isArray(raw.reasoningEfforts) ? normalizeReasoningEfforts(raw.reasoningEfforts) : undefined)],
  };
}

function isCompleteImageModel(model: Partial<ImageModelConfig>): model is ImageModelConfig {
  return Boolean(
    model.id
    && model.name?.trim()
    && model.modelId?.trim()
    && model.apiKey?.trim()
    && model.baseUrl?.trim()
  );
}

function isCompleteTextModel(model: Partial<TextModelConfig>): model is TextModelConfig {
  return Boolean(
    model.id
    && model.name?.trim()
    && model.modelId?.trim()
    && model.apiKey?.trim()
    && model.baseUrl?.trim()
  );
}

function ensureImageModels(raw?: unknown): ImageModelConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeImageModelConfig((item || {}) as Partial<ImageModelConfig>))
    .filter((item): item is ImageModelConfig => Boolean(item))
    .filter((item, index, list) => list.findIndex((candidate) => candidate.id === item.id) === index);
}

function ensureTextModels(raw?: unknown): TextModelConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeTextModelConfig((item || {}) as Partial<TextModelConfig>))
    .filter((item): item is TextModelConfig => Boolean(item))
    .filter((item, index, list) => list.findIndex((candidate) => candidate.id === item.id) === index);
}

function ensureDefaults(raw: Partial<DefaultModels> | undefined, imageModels: ImageModelConfig[], textModels: TextModelConfig[]): DefaultModels {
  const completeImageModels = imageModels.filter(isCompleteImageModel);
  const completeTextModels = textModels.filter(isCompleteTextModel);
  const firstImageModelId = completeImageModels[0]?.id || '';
  const firstTextModelId = completeTextModels[0]?.id || '';
  const preferredDefaultImageModel = completeImageModels.find((model) => model.modelId === 'gpt-image-2.6-sunburst');
  const defaultImageModelId = preferredDefaultImageModel?.id || firstImageModelId;
  const preferredDefaultTextModel = completeTextModels.find((model) => model.modelId === 'deepseek-v4.1-flash');
  const defaultTextModelId = preferredDefaultTextModel?.id || firstTextModelId;
  const next = { ...DEFAULT_DEFAULTS, ...raw };
  next.reasoningEfforts = sanitizeReasoningEfforts(raw?.reasoningEfforts);
  if (!next.reasoningEfforts) next.reasoningEfforts = {};
  for (const task of TEXT_DEFAULT_TASKS) {
    if (!next.reasoningEfforts[task]) next.reasoningEfforts[task] = 'low';
  }

  if (!completeImageModels.some((model) => model.id === next.textToImage)) next.textToImage = defaultImageModelId;
  if (!completeImageModels.some((model) => model.id === next.imageToImage)) next.imageToImage = defaultImageModelId;
  for (const task of TEXT_DEFAULT_TASKS) {
    if (!completeTextModels.some((model) => model.id === next[task])) next[task] = defaultTextModelId;
  }

  // 切图的图片编辑只能落在支持带 mask 编辑的模型上；没有这类模型时留空，
  // 由 UI 提示用户去添加，而不是硬塞一个注定 400 的模型。
  const sliceCapable = completeImageModels.filter(isSliceCapableImageModel);
  if (!sliceCapable.some((model) => model.id === next.sliceImageEdit)) {
    const preferredSliceImageModel = sliceCapable.find((model) => model.modelId === 'gpt-image-2.6-sunburst');
    next.sliceImageEdit = preferredSliceImageModel?.id || sliceCapable[0]?.id || '';
  }

  return next;
}

/**
 * 该图片模型能否用于切图的图片编辑（AI 透明化 / 背景补齐）。
 *
 * 这两项都要打 `/v1/images/edits`，并且背景补齐还要传 `mask`。
 * 只有真 GPT Image 这类 openai 协议模型有这个端点。
 * Gemini 走 generateContent 没有 mask 语义；Antigravity Gemini 虽然挂 openai
 * 协议，上游仍是 Gemini image，同样没有 mask edits。
 * Grok 的 edits 也不接受 mask 参数。所以在选择器层就把它们过滤掉，
 * 而不是等请求 400 才告诉用户。
 */
export function isSliceCapableImageModel(model: ImageModelConfig): boolean {
  if (model.protocol !== 'openai') return false;
  if (model.builtinPreset === 'antigravity-gemini-image') return false;
  const modelId = String(model.modelId || '').toLowerCase();
  if (modelId.includes('gemini') && modelId.includes('image')) return false;
  return true;
}

/** 可用于切图图片编辑的模型列表。 */
export function getSliceCapableImageModels(registry: NovaModelRegistry): ImageModelConfig[] {
  return getCompleteImageModels(registry).filter(isSliceCapableImageModel);
}

const BUILTIN_MODEL_DISPLAY_NAMES: Record<string, string> = {
  'gpt-image-2': 'GPT Image 2',
  'gpt-image-2.5': 'GPT Image 2.5',
  'gpt-image-2.6': 'GPT Image 2.6',
  'gpt-image-2.6-flare': 'GPT Image 2.6 Flare',
  'gpt-image-2.6-sunburst': 'GPT Image 2.6 Sunburst',
  'deepseek-v4-pro': 'DeepSeek V4 Pro',
  'deepseek-v4.1-flash': 'DeepSeek V4.1 Flash',
  'gpt-6.3-astra': 'GPT 6.3 Astra',
};

function getBuiltinModelDisplayName(modelId: string): string {
  return BUILTIN_MODEL_DISPLAY_NAMES[modelId] || modelId;
}

function getSeedProviders(): ProviderConfig[] {
  const apiKey = '';
  // 站点不预置 Key，但内置供应商条目必须始终存在：用户打开设置就能看到它并填自己的 Key。
  const imageIds = ['gpt-image-2', 'gpt-image-2.5', 'gpt-image-2.6', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'];
  const textIds = ['deepseek-v4-pro', 'deepseek-v4.1-flash', 'gpt-6.3-astra'];
  const models: ProviderConfig['models'] = [];
  for (const modelId of imageIds) models.push({ modelId, name: getBuiltinModelDisplayName(modelId), uses: ['image'] });
  for (const modelId of textIds) {
    const textProtocol: TextProviderProtocol = modelId === 'gpt-6.3-astra' ? 'openai-responses' : 'openai-chat-completions';
    models.push({
      modelId,
      name: getBuiltinModelDisplayName(modelId),
      uses: ['text'],
      textProtocol,
      reasoningEfforts: [...getAgentReasoningEfforts(textProtocol, modelId)],
    });
  }
  return [
    {
      id: 'prov_yaoxing',
      name: '遥星创悦',
      kind: 'openai-compatible',
      apiKey,
      baseUrl: 'https://www.yaoxingai.best',
      models,
    },
  ];
}

function getInitialRegistry(): NovaModelRegistry {
  const providers = getSeedProviders();
  if (providers.length === 0) {
    return { providers: [], imageModels: [], textModels: [], defaults: DEFAULT_DEFAULTS };
  }
  const derived = deriveImageAndTextModels(providers);
  return {
    providers,
    imageModels: derived.imageModels,
    textModels: derived.textModels,
    defaults: ensureDefaults(undefined, derived.imageModels, derived.textModels),
  };
}

function isGeminiImageModelId(modelId: string): boolean {
  const id = String(modelId || '').toLowerCase();
  return (id.includes('gemini') && id.includes('image')) || id.includes('nano-banana');
}

function isGptImageModelId(modelId: string): boolean {
  const id = String(modelId || '').toLowerCase();
  return id.includes('gpt-image') || id.includes('dall-e') || id.includes('dalle');
}

export function resolveDerivedImagePreset(
  kind: ProviderConfig['kind'],
  modelId: string,
  stored?: BuiltinImagePresetId,
): BuiltinImagePresetId {
  const inferred = inferImagePreset(kind, modelId);
  const storedOk = stored && stored in BUILTIN_IMAGE_PRESETS ? stored : undefined;
  if (isGeminiImageModelId(modelId) && (!storedOk || storedOk.startsWith('gpt-image') || storedOk.startsWith('grok-') || storedOk.startsWith('doubao') || storedOk.startsWith('alibaba'))) {
    return inferred;
  }
  if (isGptImageModelId(modelId)) return inferImagePreset('openai-compatible', modelId);
  return storedOk || inferred;
}

export function resolveDerivedImageProtocol(
  kind: ProviderConfig['kind'],
  modelId: string,
  presetId: BuiltinImagePresetId,
  explicitProtocol?: ProviderProtocol,
): ProviderProtocol {
  if (explicitProtocol) return explicitProtocol;
  if (presetId === 'gemini-nano-banana-3' || /^(?:gemini-)?nano-banana-3/i.test(modelId)) return 'google';
  if (presetId.startsWith('grok-') || /grok-imagine-image|grok-imagine-edit/.test(modelId.toLowerCase())) return 'grok';
  if (presetId.startsWith('doubao') || modelId.toLowerCase().includes('seedream')) return 'doubao';
  if (presetId.startsWith('alibaba') || /qwen-image|^wan2/.test(modelId.toLowerCase())) return 'alibaba-dashscope';
  if (isGptImageModelId(modelId) || presetId.startsWith('gpt-image')) return 'openai';
  if (presetId === 'antigravity-gemini-image') return 'openai';
  if (presetId.startsWith('gemini') || isGeminiImageModelId(modelId)) {
    return kind === 'google' ? 'google' : 'openai';
  }
  return imageProtocolForKind(kind);
}

function uniquifyDisplayNames<T extends { name: string; modelId: string }>(
  models: T[],
  providerNames: string[],
): T[] {
  const used = new Map<string, number>();
  return models.map((model, index) => {
    const base = model.name.trim() || model.modelId;
    const provider = String(providerNames[index] || '').trim();
    const clash = models.filter((item) => (item.name.trim() || item.modelId) === base).length > 1;
    let name = clash && provider && provider !== base ? `${base}（${provider}）` : base;
    const count = (used.get(name) || 0) + 1;
    used.set(name, count);
    if (count > 1) name = `${name} · ${count}`;
    return { ...model, name };
  });
}

export function deriveImageAndTextModels(providers: ProviderConfig[]): {
  imageModels: ImageModelConfig[];
  textModels: TextModelConfig[];
} {
  const imageModels: ImageModelConfig[] = [];
  const textModels: TextModelConfig[] = [];
  const imageProviderNames: string[] = [];
  const textProviderNames: string[] = [];

  for (const provider of providers) {
    const apiKey = provider.apiKey.trim();
    const baseUrl = normalizeProviderBaseUrl(provider.baseUrl);
    if (!apiKey || !baseUrl) continue;

    for (const entry of provider.models) {
      if (entry.uses.includes('image')) {
        const effectiveKind = entry.imageProtocol === 'google' ? 'google' : provider.kind;
        const presetId = resolveDerivedImagePreset(effectiveKind, entry.modelId, entry.builtinPreset);
        const preset = BUILTIN_IMAGE_PRESETS[presetId];
        const protocol = resolveDerivedImageProtocol(provider.kind, entry.modelId, presetId, entry.imageProtocol);
        const defaultMaxRefs = entry.modelId.toLowerCase() === 'grok-imagine-image-2.0' ? 5 : preset.maxRefImages;
        imageModels.push({
          id: entry.imageConfigId || `${provider.id}::img::${entry.modelId}`,
          protocol,
          name: String(entry.name || '').trim() || entry.modelId,
          modelId: entry.modelId,
          apiKey,
          baseUrl,
          builtinPreset: presetId,
          maxRefImages: Number.isFinite(entry.maxRefImages) && Number(entry.maxRefImages) >= 0
            ? Math.floor(Number(entry.maxRefImages))
            : defaultMaxRefs,
          maxOutputSize: entry.maxOutputSize || preset.maxOutputSize,
          supportsAdvancedParams: (protocol === 'openai'
            || presetId === 'gemini-nano-banana-3'
            || /^(?:gemini-)?nano-banana-3/i.test(entry.modelId))
            ? (typeof entry.supportsAdvancedParams === 'boolean'
              ? entry.supportsAdvancedParams
              : preset.supportsAdvancedParams)
            : false,
          ...(entry.omitResponseFormat === true ? { omitResponseFormat: true } : {}),
        });
        imageProviderNames.push(provider.name);
      }

      if (entry.uses.includes('text')) {
        const protocol = isTextProviderProtocol(entry.textProtocol)
          ? entry.textProtocol
          : guessTextProtocol(provider.kind, entry.modelId);
        textModels.push({
          id: entry.textConfigId || `${provider.id}::txt::${entry.modelId}`,
          protocol,
          name: String(entry.name || '').trim() || entry.modelId,
          modelId: entry.modelId,
          apiKey,
          baseUrl,
          note: getTextProviderDescription(protocol),
          reasoningEfforts: [...getAgentReasoningEfforts(protocol, entry.modelId, entry.reasoningEfforts)],
        });
        textProviderNames.push(provider.name);
      }
    }
  }

  return {
    imageModels: uniquifyDisplayNames(imageModels, imageProviderNames),
    textModels: uniquifyDisplayNames(textModels, textProviderNames),
  };
}

/** 老版本本地注册表补齐内置模型：友好名称、gpt-6.3-astra、DeepSeek 思考档位。 */
function ensureBuiltinProviderModels(providers: ProviderConfig[]): ProviderConfig[] {
  const builtinGptModel: ProviderModelEntry = {
    modelId: 'gpt-6.3-astra',
    name: getBuiltinModelDisplayName('gpt-6.3-astra'),
    uses: ['text'],
    textProtocol: 'openai-responses',
    reasoningEfforts: [...getAgentReasoningEfforts('openai-responses', 'gpt-6.3-astra')],
  };
  return providers.map((provider) => {
    const isYaoxingProvider = provider.id === 'prov_yaoxing' || provider.pluginId === 'yaoxing';
    if (!isYaoxingProvider) return provider;

    let modelsChanged = false;
    const models = provider.models.map((entry) => {
      const builtinName = BUILTIN_MODEL_DISPLAY_NAMES[entry.modelId];
      if (!builtinName) return entry;
      const currentName = String(entry.name || '').trim();
      if (currentName && currentName !== entry.modelId) return entry;
      if (currentName === builtinName) return entry;
      modelsChanged = true;
      return { ...entry, name: builtinName };
    });

    const hasBuiltinGpt = models.some((entry) => entry.modelId === builtinGptModel.modelId);
    const nextModels = hasBuiltinGpt ? models : [...models, { ...builtinGptModel, uses: [...builtinGptModel.uses] }];
    if (!modelsChanged && hasBuiltinGpt) return provider;
    return { ...provider, models: nextModels };
  });
}

function hydrateRegistry(parsed: Partial<NovaModelRegistry>): NovaModelRegistry {
  let providers = ensureBuiltinProviderModels(ensureProviders(parsed.providers));
  const legacyImageModels = ensureImageModels(parsed.imageModels);
  const legacyTextModels = ensureTextModels(parsed.textModels);
  if (providers.length === 0 && (legacyImageModels.length > 0 || legacyTextModels.length > 0)) {
    providers = migrateLegacyProviders(legacyImageModels, legacyTextModels);
  }
  const derived = deriveImageAndTextModels(providers);
  const imageModels = derived.imageModels.length > 0 || providers.length > 0
    ? derived.imageModels
    : legacyImageModels;
  const textModels = derived.textModels.length > 0 || providers.length > 0
    ? derived.textModels
    : legacyTextModels;
  return {
    providers,
    imageModels,
    textModels,
    defaults: ensureDefaults(parsed.defaults, imageModels, textModels),
  };
}

/** 一次性将线上默认值切到：图片 GPT Image 2.6 Sunburst、所有文本任务 DeepSeek V4.1 Flash，思考档位均为低。 */
function applyBuiltinTaskDefaults(registry: NovaModelRegistry): NovaModelRegistry {
  const completeImageModels = registry.imageModels.filter(isCompleteImageModel);
  const completeTextModels = registry.textModels.filter(isCompleteTextModel);
  const sunburst = completeImageModels.find((model) => model.modelId === 'gpt-image-2.6-sunburst');
  const sliceCapableSunburst = sunburst && isSliceCapableImageModel(sunburst) ? sunburst : undefined;
  const flash = completeTextModels.find((model) => model.modelId === 'deepseek-v4.1-flash');
  const defaults: DefaultModels = { ...registry.defaults };
  if (sunburst) {
    defaults.textToImage = sunburst.id;
    defaults.imageToImage = sunburst.id;
  }
  if (sliceCapableSunburst) {
    defaults.sliceImageEdit = sliceCapableSunburst.id;
  }
  if (flash) {
    for (const task of TEXT_DEFAULT_TASKS) {
      defaults[task] = flash.id;
    }
  }
  const reasoningEfforts = { ...(defaults.reasoningEfforts || {}) };
  for (const task of TEXT_DEFAULT_TASKS) reasoningEfforts[task] = 'low';
  defaults.reasoningEfforts = reasoningEfforts;
  return { ...registry, defaults };
}

export function loadRegistry(): NovaModelRegistry {
  if (typeof window === 'undefined') {
    return getInitialRegistry();
  }

  const raw = localStorage.getItem(REGISTRY_KEY);
  const registry = raw ? hydrateRegistry(JSON.parse(raw) as Partial<NovaModelRegistry>) : getInitialRegistry();
  const legacy = AGENT_REASONING_EFFORTS.find(effort => effort === localStorage.getItem('nova-agent-reasoning-effort'));
  if (legacy && !registry.defaults.reasoningEfforts?.agent) registry.defaults = { ...registry.defaults, reasoningEfforts: { ...registry.defaults.reasoningEfforts, agent: legacy } };
  if (localStorage.getItem(BUILTIN_DEFAULTS_REVISION_KEY) !== BUILTIN_DEFAULTS_REVISION) {
    const migrated = applyBuiltinTaskDefaults(registry);
    try {
      localStorage.setItem(REGISTRY_KEY, JSON.stringify(migrated));
      localStorage.setItem(BUILTIN_DEFAULTS_REVISION_KEY, BUILTIN_DEFAULTS_REVISION);
    } catch {
      // 存储不可用时保持内存中的新默认值
    }
    return migrated;
  }
  return registry;
}

export function saveRegistry(registry: NovaModelRegistry): void {
  if (typeof window === 'undefined') return;
  const normalized = hydrateRegistry(registry);
  localStorage.setItem(REGISTRY_KEY, JSON.stringify(normalized));
  localStorage.removeItem('nova-agent-reasoning-effort');
  // 广播注册表更新：外部组件（useModelRegistrySync）据此重渲染，保存后无需刷新浏览器
  window.dispatchEvent(new Event(MODEL_REGISTRY_UPDATED_EVENT));
}

export function getImageModelById(registry: NovaModelRegistry, id: string): ImageModelConfig | undefined {
  return registry.imageModels.find((model) => model.id === id);
}

export function getTextModelById(registry: NovaModelRegistry, id: string): TextModelConfig | undefined {
  return registry.textModels.find((model) => model.id === id);
}

export function getDefaultImageModel(
  registry: NovaModelRegistry,
  task: keyof Pick<DefaultModels, 'textToImage' | 'imageToImage' | 'sliceImageEdit'>,
): ImageModelConfig | undefined {
  return getImageModelById(registry, registry.defaults[task]);
}

export function getDefaultTextModel(
  registry: NovaModelRegistry,
  task: TextDefaultTask,
): TextModelConfig | undefined {
  return getTextModelById(registry, registry.defaults[task]);
}

export function getCompleteImageModels(registry: NovaModelRegistry): ImageModelConfig[] {
  return registry.imageModels.filter(isCompleteImageModel);
}

export function getCompleteTextModels(registry: NovaModelRegistry): TextModelConfig[] {
  return registry.textModels.filter(isCompleteTextModel);
}

export function getImageModelOutputSizes(model: ImageModelConfig): ImageOutputSize[] {
  if (model.builtinPreset === 'doubao-seedream') {
    return model.maxOutputSize === '4K' ? ['2K', '4K'] : ['2K'];
  }

  switch (model.maxOutputSize) {
    case '8K':
      return ['1K', '2K', '4K', '8K'];
    case '4K':
      return ['1K', '2K', '4K'];
    case '2K':
      return ['1K', '2K'];
    case '512':
      return ['512'];
    case '1K':
    default:
      return ['1K'];
  }
}

export function generateModelId(prefix: string = 'model'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}
