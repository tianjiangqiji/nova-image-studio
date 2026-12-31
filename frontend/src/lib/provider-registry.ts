import { getLocale, t, translate, type Locale } from '@/lib/i18n';
import type {
  BuiltinImagePresetId,
  ImageModelConfig,
  ImageOutputSize,
  ProviderProtocol,
  TextModelConfig,
} from '@/lib/nova-models';
import type { InstalledPlugin, PluginModelRule } from '@/lib/plugin-schema';
import { getTextProviderLabel, isTextProviderProtocol, type TextProviderProtocol } from '@/lib/nova-text-protocol';
import { normalizeReasoningEfforts, type AgentReasoningEffort } from '@/lib/agent-model-capabilities';

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export type ModelUse = 'text' | 'image' | 'video' | 'audio';

export type ProviderKind =
  | 'openai-compatible'
  | 'google'
  | 'anthropic-messages'
  | 'grok'
  | 'doubao'
  | 'alibaba-dashscope';

export interface ProviderModelEntry {
  id?: string;
  modelId: string;
  name: string;
  uses: ModelUse[];
  manual?: boolean;
  imageConfigId?: string;
  textConfigId?: string;
  builtinPreset?: BuiltinImagePresetId;
  textProtocol?: TextProviderProtocol;
  reasoningEfforts?: AgentReasoningEffort[];
  imageProtocol?: ProviderProtocol;
  maxRefImages?: number;
  maxOutputSize?: ImageOutputSize;
  supportsAdvancedParams?: boolean;
  omitResponseFormat?: boolean;
}

export interface ProviderConfig {
  id: string;
  pluginId?: string;
  name: string;
  kind: ProviderKind;
  apiKey: string;
  baseUrl: string;
  models: ProviderModelEntry[];
}

export const PROVIDER_KIND_OPTIONS: { value: ProviderKind; label: string }[] = [
  { value: 'openai-compatible', label: 'OpenAI 兼容' },
  { value: 'google', label: 'Google Gemini' },
  { value: 'anthropic-messages', label: 'Claude Messages' },
  { value: 'grok', label: 'Grok / xAI' },
  { value: 'doubao', label: '豆包 Seedream' },
  { value: 'alibaba-dashscope', label: '阿里百炼' },
];

export function getProviderKindOptions(locale: Locale = getLocale()): { value: ProviderKind; label: string }[] {
  return [
    { value: 'openai-compatible', label: translate(locale, 'provider.kindOpenAiCompatible') },
    { value: 'google', label: translate(locale, 'provider.kindGoogle') },
    { value: 'anthropic-messages', label: translate(locale, 'provider.kindAnthropic') },
    { value: 'grok', label: translate(locale, 'provider.kindGrok') },
    { value: 'doubao', label: translate(locale, 'provider.kindDoubao') },
    { value: 'alibaba-dashscope', label: translate(locale, 'provider.kindDashScope') },
  ];
}

export const MODEL_USE_OPTIONS: { value: ModelUse; label: string }[] = [
  { value: 'text', label: '文本' },
  { value: 'image', label: '图片' },
  { value: 'video', label: '视频' },
  { value: 'audio', label: '音频' },
];

const MODEL_USES: ModelUse[] = ['text', 'image', 'video', 'audio'];

function trimTrailingSlashes(value: string): string {
  return String(value || '').trim().replace(/\/+$/, '');
}

export function normalizeProviderBaseUrl(baseUrl: string): string {
  return trimTrailingSlashes(baseUrl);
}

export function isProviderKind(value: unknown): value is ProviderKind {
  return PROVIDER_KIND_OPTIONS.some((option) => option.value === value);
}

function isModelUse(value: unknown): value is ModelUse {
  return value === 'text' || value === 'image' || value === 'video' || value === 'audio';
}

export function listProtocolForKind(kind: ProviderKind): string {
  if (kind === 'google') return 'google';
  if (kind === 'anthropic-messages') return 'anthropic-messages';
  return 'openai';
}

export function imageProtocolForKind(kind: ProviderKind): ProviderProtocol {
  if (kind === 'google') return 'google';
  if (kind === 'grok') return 'grok';
  if (kind === 'doubao') return 'doubao';
  if (kind === 'alibaba-dashscope') return 'alibaba-dashscope';
  return 'openai';
}

export function textProtocolForKind(kind: ProviderKind): TextProviderProtocol {
  if (kind === 'google') return 'google-gemini';
  if (kind === 'anthropic-messages') return 'anthropic-messages';
  return 'openai-chat-completions';
}

export function guessTextProtocol(kind: ProviderKind, modelId: string): TextProviderProtocol {
  if (kind === 'google') return 'google-gemini';
  if (kind === 'anthropic-messages') return 'anthropic-messages';
  const id = String(modelId || '').toLowerCase();
  if (/^gpt-5(\b|[.-])|^o[1-4](\b|[.-])|^chatgpt/.test(id)) return 'openai-responses';
  return textProtocolForKind(kind);
}

export const TEXT_PROTOCOL_OPTIONS: { value: TextProviderProtocol; label: string }[] = [
  { value: 'openai-responses', label: getTextProviderLabel('openai-responses') },
  { value: 'openai-chat-completions', label: getTextProviderLabel('openai-chat-completions') },
  { value: 'anthropic-messages', label: getTextProviderLabel('anthropic-messages') },
  { value: 'google-gemini', label: getTextProviderLabel('google-gemini') },
];

export function isMiniMaxH3Image(modelId: string): boolean {
  return /^minimax-h3-image(?:-highspeed)?$/i.test(modelId);
}

export function isImagineArtImageModel(modelId: string): boolean {
  return /^imagineart-(?:2\.0|1\.5(?:-pro)?)$/i.test(modelId);
}

export function inferImagePreset(kind: ProviderKind, modelId: string): BuiltinImagePresetId {
  const id = String(modelId || '').toLowerCase();
  if (isMiniMaxH3Image(id)) return 'minimax-h3-image';
  if (isImagineArtImageModel(id)) return 'imagineart-image';
  if (/^(?:gemini-)?nano-banana-3(?:-c|-tokens)?$/.test(id)) {
    return 'gemini-nano-banana-3';
  }
  if (kind === 'google' || (id.includes('gemini') && id.includes('image'))) {
    if (kind === 'openai-compatible' || kind === 'grok' || kind === 'doubao' || kind === 'alibaba-dashscope') {
      return 'antigravity-gemini-image';
    }
    if (id.includes('lite')) return 'gemini-3.1-flash-lite-image';
    if (id.includes('3.1') && id.includes('flash')) return 'gemini-3.1-flash-image-preview';
    if (id.includes('pro')) return 'gemini-3-pro-image-preview';
    if (id.includes('2.5')) return 'gemini-2.5-flash-image';
    return kind === 'google' ? 'gemini-3-pro-image-preview' : 'antigravity-gemini-image';
  }
  if (kind === 'grok' || id.includes('grok-imagine')) {
    if (id.includes('edit')) return 'grok-imagine-image-edit';
    if (id.includes('quality')) return 'grok-imagine-image-quality';
    return 'grok-imagine-image';
  }
  if (kind === 'doubao' || id.includes('seedream') || id.includes('doubao')) {
    return 'doubao-seedream';
  }
  if (kind === 'alibaba-dashscope' || id.includes('qwen-image') || id.includes('wan2')) {
    if (id.includes('wan2')) return 'alibaba-wan-image';
    return 'alibaba-qwen-image';
  }
  if (/^gpt-image-2\.6(?:-|$)/.test(id)) {
    if (/-pro(?:-|$)/.test(id)) return 'gpt-image-2.6-pro';
    return /^gpt-image-2\.6-sunburst(?:-|$)/.test(id) ? 'gpt-image-2.6-sunburst' : 'gpt-image-2.6';
  }
  return 'gpt-image-2';
}

export function guessModelUses(modelId: string): ModelUse[] {
  const id = String(modelId || '').toLowerCase();
  if (isMiniMaxH3Image(id)) return ['image'];
  // ImagineArt has no text model; frame is its video model, the rest of the
  // imagineart-* catalog (2.0, 1.5, edit, enhance) is image work.
  if (/^imagineart-frame/.test(id)) return ['video'];
  if (/^imagineart-/.test(id)) return ['image'];
  const uses: ModelUse[] = [];
  const isVideo = /sora|kling|runway|luma|\bveo\b|imagine-video|[-_/]video|seedance|minimax-h3/.test(id);
  const isAudio = /\btts\b|whisper|speech|\baudio\b/.test(id);
  // 只认明确的生图 id。裸 grok-imagine 不是图模，避免自动读取后误勾「图片」。
  const isImage = /imagen|dall-e|dalle|gpt-image|seedream|banana|flux|wan2|qwen-image|grok-imagine-image|grok-imagine-edit/.test(id)
    || (/(^|[^a-z])image([^a-z]|$)/.test(id) && !isVideo);
  if (isVideo) uses.push('video');
  if (isAudio) uses.push('audio');
  if (isImage) uses.push('image');
  if (uses.length === 0) uses.push('text');
  return uses;
}

export function providerModelRowId(entry: Pick<ProviderModelEntry, 'id' | 'modelId' | 'imageConfigId' | 'textConfigId'>): string {
  return String(entry.id || entry.imageConfigId || entry.textConfigId || `row_${entry.modelId}`).trim();
}

export function parseUpstreamModelList(payload: unknown): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const id = String(raw || '').trim().replace(/^models\//, '');
    if (!id || seen.has(id)) return;
    seen.add(id);
    ids.push(id);
  };

  if (!payload || typeof payload !== 'object') return ids;
  const data = payload as { data?: unknown; models?: unknown };
  if (Array.isArray(data.data)) {
    for (const item of data.data) {
      if (typeof item === 'string') {
        add(item);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      const row = item as { id?: unknown; model?: unknown; name?: unknown };
      add(String(row.id || row.model || row.name || ''));
    }
  }
  if (Array.isArray(data.models)) {
    for (const item of data.models) {
      if (typeof item === 'string') {
        add(item);
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      add(String((item as { name?: unknown }).name || ''));
    }
  }
  return ids;
}

function isImageProtocolValue(value: unknown): value is ProviderProtocol {
  return (
    value === 'google' ||
    value === 'openai' ||
    value === 'grok' ||
    value === 'doubao' ||
    value === 'alibaba-dashscope'
  );
}

function compileModelRules(rules?: PluginModelRule[]): { regex: RegExp; rule: PluginModelRule }[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const compiled: { regex: RegExp; rule: PluginModelRule }[] = [];
  for (const rule of rules) {
    if (!rule?.match) continue;
    try {
      compiled.push({ regex: new RegExp(rule.match, 'i'), rule });
    } catch {
      // 插件清单校验阶段已拦截无效正则，这里跳过异常条目保证运行稳健
    }
  }
  return compiled;
}

function buildEntryFromRule(
  modelId: string,
  name: string,
  compiledRules: { regex: RegExp; rule: PluginModelRule }[],
  manual = false,
): ProviderModelEntry | null {
  const matched = compiledRules.find(({ regex }) => regex.test(modelId))?.rule;
  if (matched?.ignore) return null;
  const uses = matched?.uses?.length ? normalizeUses(matched.uses) : guessModelUses(modelId);
  return {
    id: createId('row'),
    modelId,
    name,
    uses,
    ...(manual ? { manual: true } : {}),
    ...(isTextProviderProtocol(matched?.textProtocol) ? { textProtocol: matched.textProtocol } : {}),
    ...(isImageProtocolValue(matched?.imageProtocol) ? { imageProtocol: matched.imageProtocol } : {}),
    ...(typeof matched?.maxRefImages === 'number' ? { maxRefImages: matched.maxRefImages } : {}),
    ...(matched?.maxOutputSize ? { maxOutputSize: matched.maxOutputSize } : {}),
    ...(typeof matched?.supportsAdvancedParams === 'boolean'
      ? { supportsAdvancedParams: matched.supportsAdvancedParams }
      : {}),
  };
}

export interface FetchedModelCandidate {
  prefix: string;
  entry: ProviderModelEntry;
}

export interface ExistingFetchedModelItem {
  rowId: string;
  prefix: string;
  entry: ProviderModelEntry;
}

export interface FetchedModelSyncPlan {
  removed: ExistingFetchedModelItem[];
  added: FetchedModelCandidate[];
  synced: ExistingFetchedModelItem[];
}

export function extractModelPrefix(modelId: string): string {
  const trimmed = String(modelId || '').trim();
  if (!trimmed) return '';
  const slashIndex = trimmed.indexOf('/');
  if (slashIndex > 0) return trimmed.slice(0, slashIndex).toLowerCase();
  const dashIndex = trimmed.indexOf('-');
  if (dashIndex > 0) return trimmed.slice(0, dashIndex).toLowerCase();
  return trimmed.toLowerCase();
}

export function compareModelsByPrefix(a: string, b: string): number {
  const prefixCompare = extractModelPrefix(a).localeCompare(extractModelPrefix(b), 'en', {
    numeric: true,
    sensitivity: 'base',
  });
  if (prefixCompare !== 0) return prefixCompare;
  return String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
}

export function buildFetchedModelSyncPlan(
  existing: ProviderModelEntry[],
  fetchedIds: string[],
  rules?: PluginModelRule[],
): FetchedModelSyncPlan {
  const uniqueFetchedIds: string[] = [];
  const fetchedSet = new Set<string>();
  for (const rawId of fetchedIds) {
    const id = String(rawId || '').trim();
    if (!id || fetchedSet.has(id)) continue;
    fetchedSet.add(id);
    uniqueFetchedIds.push(id);
  }

  const existingIds = new Set(existing.map((entry) => entry.modelId));
  const compiledRules = compileModelRules(rules);

  const removed: ExistingFetchedModelItem[] = [];
  const synced: ExistingFetchedModelItem[] = [];
  for (const entry of existing) {
    const item: ExistingFetchedModelItem = {
      rowId: providerModelRowId(entry),
      prefix: extractModelPrefix(entry.modelId),
      entry,
    };
    if (fetchedSet.has(entry.modelId)) {
      synced.push(item);
    } else {
      removed.push(item);
    }
  }

  const added: FetchedModelCandidate[] = [];
  for (const modelId of uniqueFetchedIds) {
    if (existingIds.has(modelId)) continue;
    const entry = buildEntryFromRule(modelId, modelId, compiledRules);
    if (!entry) continue;
    added.push({
      prefix: extractModelPrefix(modelId),
      entry,
    });
  }

  removed.sort((a, b) => compareModelsByPrefix(a.entry.modelId, b.entry.modelId));
  added.sort((a, b) => compareModelsByPrefix(a.entry.modelId, b.entry.modelId));
  synced.sort((a, b) => compareModelsByPrefix(a.entry.modelId, b.entry.modelId));

  return { removed, added, synced };
}

export function applyFetchedModelSelection(
  existing: ProviderModelEntry[],
  selectedNewIds: string[],
  removeRowIds: string[],
  rules?: PluginModelRule[],
): ProviderModelEntry[] {
  const removeSet = new Set(removeRowIds);
  const kept = removeSet.size > 0
    ? existing.filter((entry) => !removeSet.has(providerModelRowId(entry)))
    : [...existing];

  const existingIds = new Set(kept.map((entry) => entry.modelId));
  const compiledRules = compileModelRules(rules);
  const sortedSelected = [...new Set(selectedNewIds.map((id) => String(id || '').trim()).filter(Boolean))]
    .sort(compareModelsByPrefix);

  for (const modelId of sortedSelected) {
    if (existingIds.has(modelId)) continue;
    const entry = buildEntryFromRule(modelId, modelId, compiledRules) ?? {
      id: createId('row'),
      modelId,
      name: modelId,
      uses: guessModelUses(modelId),
    };
    existingIds.add(modelId);
    kept.push(entry);
  }

  return kept;
}

export function mergeFetchedModels(
  existing: ProviderModelEntry[],
  fetchedIds: string[],
  rules?: PluginModelRule[],
): ProviderModelEntry[] {
  const byId = new Map(existing.map((entry) => [entry.modelId, entry]));
  const compiledRules = compileModelRules(rules);
  const next = [...existing];
  for (const modelId of fetchedIds) {
    if (byId.has(modelId)) continue;
    const entry = buildEntryFromRule(modelId, modelId, compiledRules);
    if (!entry) continue;
    byId.set(modelId, entry);
    next.push(entry);
  }
  return next;
}

function normalizeUses(raw: unknown): ModelUse[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(isModelUse).filter((use, index, list) => list.indexOf(use) === index);
}

export function normalizeProviderModelEntry(raw: Partial<ProviderModelEntry> | null | undefined): ProviderModelEntry | null {
  const modelId = String(raw?.modelId || '').trim();
  if (!modelId) return null;
  return {
    id: providerModelRowId({
      id: String(raw?.id || '').trim(),
      modelId,
      imageConfigId: String(raw?.imageConfigId || '').trim() || undefined,
      textConfigId: String(raw?.textConfigId || '').trim() || undefined,
    }),
    modelId,
    name: String(raw?.name || modelId).trim() || modelId,
    uses: normalizeUses(raw?.uses),
    manual: raw?.manual === true,
    imageConfigId: String(raw?.imageConfigId || '').trim() || undefined,
    textConfigId: String(raw?.textConfigId || '').trim() || undefined,
    builtinPreset: raw?.builtinPreset,
    textProtocol: isTextProviderProtocol(raw?.textProtocol) ? raw.textProtocol : undefined,
    reasoningEfforts: Array.isArray(raw?.reasoningEfforts) ? normalizeReasoningEfforts(raw.reasoningEfforts) : undefined,
    imageProtocol: isImageProtocolValue(raw?.imageProtocol) ? raw.imageProtocol : undefined,
    maxRefImages: raw?.maxRefImages,
    maxOutputSize: raw?.maxOutputSize,
    supportsAdvancedParams: raw?.supportsAdvancedParams,
    ...(raw?.omitResponseFormat === true ? { omitResponseFormat: true } : {}),
  };
}

export function normalizeProviderConfig(raw: Partial<ProviderConfig> | null | undefined): ProviderConfig | null {
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  const models = Array.isArray(raw?.models)
    ? raw.models
      .map((item) => normalizeProviderModelEntry(item))
      .filter((item): item is ProviderModelEntry => Boolean(item))
      .filter((item, index, list) => list.findIndex((candidate) => candidate.id === item.id) === index)
    : [];
  const pluginId = String(raw?.pluginId || '').trim();
  return {
    id,
    ...(pluginId ? { pluginId } : {}),
    name: String(raw?.name || '').trim(),
    kind: isProviderKind(raw?.kind) ? raw.kind : 'openai-compatible',
    apiKey: String(raw?.apiKey || '').trim(),
    baseUrl: normalizeProviderBaseUrl(String(raw?.baseUrl || '')),
    models,
  };
}

export function ensureProviders(raw: unknown): ProviderConfig[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => normalizeProviderConfig((item || {}) as Partial<ProviderConfig>))
    .filter((item): item is ProviderConfig => Boolean(item))
    .filter((item, index, list) => list.findIndex((candidate) => candidate.id === item.id) === index);
}

export function createProviderDraft(): ProviderConfig {
  return {
    id: createId('prov'),
    name: '',
    kind: 'openai-compatible',
    apiKey: '',
    baseUrl: '',
    models: [],
  };
}

export function createProviderDraftFromPlugin(plugin: InstalledPlugin): ProviderConfig {
  const defaultKind = isProviderKind(plugin.provider?.defaultKind)
    ? plugin.provider.defaultKind
    : 'openai-compatible';
  const models: ProviderModelEntry[] = (plugin.provider?.presetModels || []).map((preset) => ({
    id: createId('row'),
    modelId: preset.modelId,
    name: preset.name?.trim() || preset.modelId,
    uses: preset.uses?.length ? normalizeUses(preset.uses) : guessModelUses(preset.modelId),
    ...(isTextProviderProtocol(preset.textProtocol) ? { textProtocol: preset.textProtocol } : {}),
    ...(isImageProtocolValue(preset.imageProtocol) ? { imageProtocol: preset.imageProtocol } : {}),
    ...(typeof preset.maxRefImages === 'number' ? { maxRefImages: preset.maxRefImages } : {}),
    ...(preset.maxOutputSize ? { maxOutputSize: preset.maxOutputSize } : {}),
    ...(typeof preset.supportsAdvancedParams === 'boolean'
      ? { supportsAdvancedParams: preset.supportsAdvancedParams }
      : {}),
  }));
  return {
    id: createId('prov'),
    pluginId: plugin.id,
    name: plugin.name,
    kind: defaultKind,
    apiKey: '',
    baseUrl: normalizeProviderBaseUrl(plugin.credential.defaultBaseUrl),
    models,
  };
}

export function addManualProviderModel(
  provider: ProviderConfig,
  modelId: string,
  rules?: PluginModelRule[],
): ProviderConfig {
  const id = String(modelId || '').trim();
  if (!id) return provider;
  const duplicateCount = provider.models.filter((entry) => entry.modelId === id).length;
  const name = duplicateCount > 0 ? `${id} (${duplicateCount + 1})` : id;
  const compiledRules = compileModelRules(rules);
  const entry = buildEntryFromRule(id, name, compiledRules, true) ?? {
    id: createId('row'),
    modelId: id,
    name,
    uses: guessModelUses(id),
    manual: true,
  };
  return {
    ...provider,
    models: [...provider.models, entry],
  };
}

export function setProviderModelUse(
  provider: ProviderConfig,
  rowId: string,
  use: ModelUse,
): ProviderConfig {
  const matchedByRowId = provider.models.filter((entry) => providerModelRowId(entry) === rowId);
  const targets = matchedByRowId.length > 0
    ? matchedByRowId
    : provider.models.filter((entry) => entry.modelId === rowId);
  const targetKeys = new Set(targets.map((entry) => providerModelRowId(entry)));
  return {
    ...provider,
    models: provider.models.map((entry) => {
      if (!targetKeys.has(providerModelRowId(entry))) return entry;
      return {
        ...entry,
        uses: [use],
      };
    }),
  };
}

export function toggleProviderModelUse(
  provider: ProviderConfig,
  rowId: string,
  use: ModelUse,
): ProviderConfig {
  const matchedByRowId = provider.models.filter((entry) => providerModelRowId(entry) === rowId);
  const targets = matchedByRowId.length > 0
    ? matchedByRowId
    : provider.models.filter((entry) => entry.modelId === rowId);
  const targetKeys = new Set(targets.map((entry) => providerModelRowId(entry)));
  return {
    ...provider,
    models: provider.models.map((entry) => {
      if (!targetKeys.has(providerModelRowId(entry))) return entry;
      const has = entry.uses.includes(use);
      return {
        ...entry,
        uses: has ? entry.uses.filter((item) => item !== use) : [...entry.uses, use],
      };
    }),
  };
}

function kindFromLegacy(protocol: string): ProviderKind {
  if (protocol === 'google' || protocol === 'google-gemini') return 'google';
  if (protocol === 'anthropic-messages') return 'anthropic-messages';
  if (protocol === 'grok') return 'grok';
  if (protocol === 'doubao') return 'doubao';
  if (protocol === 'alibaba-dashscope') return 'alibaba-dashscope';
  return 'openai-compatible';
}

function groupKey(apiKey: string, baseUrl: string): string {
  return `${apiKey.trim()}@@${normalizeProviderBaseUrl(baseUrl).toLowerCase()}`;
}

export function migrateLegacyProviders(
  imageModels: ImageModelConfig[],
  textModels: TextModelConfig[],
): ProviderConfig[] {
  const groups = new Map<string, ProviderConfig>();

  const takeGroup = (apiKey: string, baseUrl: string, protocol: string, name: string): ProviderConfig => {
    const key = groupKey(apiKey, baseUrl);
    const existing = groups.get(key);
    if (existing) return existing;
    const provider: ProviderConfig = {
      id: createId('prov'),
      name: name.trim() || t('provider.defaultProviderName'),
      kind: kindFromLegacy(protocol),
      apiKey: apiKey.trim(),
      baseUrl: normalizeProviderBaseUrl(baseUrl),
      models: [],
    };
    groups.set(key, provider);
    return provider;
  };

  for (const model of imageModels) {
    const provider = takeGroup(model.apiKey, model.baseUrl, model.protocol, model.name);
    const current = provider.models.find((entry) => entry.modelId === model.modelId);
    if (current) {
      if (!current.uses.includes('image')) current.uses.push('image');
      current.imageConfigId = model.id;
      current.builtinPreset = model.builtinPreset;
      if (model.omitResponseFormat) current.omitResponseFormat = true;
      continue;
    }
    provider.models.push({
      id: model.id || createId('row'),
      modelId: model.modelId,
      name: model.name || model.modelId,
      uses: ['image'],
      imageConfigId: model.id,
      builtinPreset: model.builtinPreset,
      maxRefImages: model.maxRefImages,
      maxOutputSize: model.maxOutputSize,
      supportsAdvancedParams: model.supportsAdvancedParams,
      ...(model.omitResponseFormat ? { omitResponseFormat: true } : {}),
    });
  }

  for (const model of textModels) {
    const provider = takeGroup(model.apiKey, model.baseUrl, model.protocol, model.name);
    const current = provider.models.find((entry) => entry.modelId === model.modelId);
    if (current) {
      if (!current.uses.includes('text')) current.uses.push('text');
      current.textConfigId = model.id;
      if (isTextProviderProtocol(model.protocol)) current.textProtocol = model.protocol;
      current.reasoningEfforts = model.reasoningEfforts;
      continue;
    }
    provider.models.push({
      id: model.id || createId('row'),
      modelId: model.modelId,
      name: model.name || model.modelId,
      uses: ['text'],
      textConfigId: model.id,
      textProtocol: isTextProviderProtocol(model.protocol) ? model.protocol : undefined,
      reasoningEfforts: model.reasoningEfforts,
    });
  }

  return [...groups.values()];
}

export function isCompleteProvider(provider: ProviderConfig): boolean {
  return Boolean(provider.name.trim() && provider.apiKey.trim() && provider.baseUrl.trim());
}

export { MODEL_USES };
