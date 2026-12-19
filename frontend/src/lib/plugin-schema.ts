/**
 * 插件 ui.schema 的类型与求解。
 *
 * 宿主不认识任何具体上游：facet 之间的组合关系写在 `modelSelector.variants` 这张扁平表里，
 * 「哪些选项可用、哪个素材槽放几个、哪个字段变必填」全部由这里从 schema 求出来。
 *
 * 后端 backend/plugin-runtime/input.js 是同一套规则的权威实现。这一份只用于即时反馈，
 * 提交仍会被后端重新校验一遍——Node 与 TS 之间没法共享实现，宁可写两遍也不能让后端信任前端。
 */

import { getLocale, translate, type Locale } from '@/lib/i18n';

export type MediaKind = 'images' | 'videos' | 'audios';

export type PluginFieldType = 'textarea' | 'text' | 'select' | 'select-grid' | 'media' | 'switch' | 'integer' | 'scenes' | 'keyframes' | 'task-id';

/** `{ "mode": ["first-last-frame"] }`：所有键都要命中，键内任一命中即可 */
export type FacetCondition = Record<string, (string | number | boolean)[]>;

export interface PluginFacet {
  key: string;
  label: string;
  icon?: string;
  control?: string;
  /** 只有一个可选值时不显示这个控件 */
  hideWhenSingle?: boolean;
}

export interface PluginFacetOption {
  value: string | number;
  label: string;
  /** 展开列表里用的完整名称，缺省用 label */
  fullLabel?: string;
  description?: string;
}

export interface PluginVariant {
  model: string;
  [facetKey: string]: string | number;
}

export interface PluginModelSelector {
  label?: string;
  familyLabel?: string;
  familyDescription?: string;
  facets: PluginFacet[];
  facetOptions: Record<string, PluginFacetOption[]>;
  variants: PluginVariant[];
}

export interface PluginFieldOption {
  value: string | number;
  label: string;
  description?: string;
  /** 只有在这些 facet / 字段取值下才可选 */
  availableWhen?: FacetCondition;
}

export interface PluginMediaMaxCount {
  byFacet: string;
  values: Record<string, number>;
  default?: number;
}

export interface MediaDurationLimit {
  when?: FacetCondition;
  minSeconds: number;
  maxSeconds: number;
  maxTotalSeconds?: number;
}

export interface PluginField {
  key: string;
  type: PluginFieldType;
  label?: string;
  icon?: string;
  hint?: string;
  /** 变必填时替换 hint 的文案 */
  requiredHint?: string;
  placeholder?: string;
  required?: boolean;
  requiredIf?: FacetCondition;
  showIf?: FacetCondition;
  hideIf?: FacetCondition;
  advanced?: boolean;
  min?: number;
  max?: number;
  durationField?: string;
  durationLimit?: MediaDurationLimit;
  extensions?: string[];
  maxBytes?: number;
  rules?: ({ when: FacetCondition } & Pick<PluginField, 'maxCount' | 'maxLength' | 'required' | 'durationLimit' | 'extensions' | 'maxBytes'>)[];
  hideWhenSingle?: boolean;
  default?: string | number | boolean;
  maxLength?: number;
  rows?: number;
  columns?: number;
  suffix?: string;
  presets?: string[];
  options?: PluginFieldOption[];
  /** type=media */
  kind?: MediaKind;
  style?: 'thumbnail' | 'chip' | 'frame';
  accent?: string;
  maxCount?: number | PluginMediaMaxCount;
}

export interface PluginUiSchema {
  apiVersion: number;
  upgrade?: { when: FacetCondition; target: FacetValues; idField: string; validHours: number; carryFields?: string[] };
  /** 按量计费时，数量取哪个字段的值（如 seconds） */
  priceQuantityField?: string;
  layout?: { toolbar?: string[]; body?: string[] };
  modelSelector: PluginModelSelector;
  fields: PluginField[];
}

export interface PluginPrice {
  unit: 'per-second' | 'per-call';
  amount: number;
  currency?: string;
}

export interface PluginModelInfo {
  id: string;
  name: string;
  shortName: string;
  description?: string;
  price: PluginPrice | null;
}

export interface PluginCredentialSpec {
  source: 'client';
  label: string;
  defaultBaseUrl: string;
  baseUrlEditable?: boolean;
  helpUrl?: string;
}

export type PluginCapability = 'text' | 'image' | 'video';

export interface PluginSponsorPerks {
  title?: string;
  description?: string;
  code?: string;
  url?: string;
}

export interface PluginSponsorLink {
  label: string;
  url: string;
}

export interface PluginSponsorInfo {
  badge?: string;
  summary?: string;
  highlights?: string[];
  perks?: string | PluginSponsorPerks;
  links?: PluginSponsorLink[];
}

export interface PluginPresetModel {
  modelId: string;
  name?: string;
  uses?: ('text' | 'image' | 'video' | 'audio')[];
  textProtocol?: 'openai-responses' | 'openai-chat-completions' | 'anthropic-messages' | 'google-gemini';
  imageProtocol?: 'google' | 'openai' | 'grok' | 'doubao' | 'alibaba-dashscope';
  maxRefImages?: number;
  maxOutputSize?: '512' | '1K' | '2K' | '4K' | '8K';
  supportsAdvancedParams?: boolean;
}

export interface PluginModelRule extends Omit<PluginPresetModel, 'modelId' | 'name'> {
  match: string;
  ignore?: boolean;
}

export interface PluginProviderProfile {
  defaultKind?: 'openai-compatible' | 'google' | 'anthropic-messages' | 'grok' | 'doubao' | 'alibaba-dashscope';
  listProtocol?: 'openai' | 'google' | 'anthropic-messages';
  presetModels?: PluginPresetModel[];
  modelRules?: PluginModelRule[];
}

export interface PluginLocaleOptionTranslation {
  label?: string;
  fullLabel?: string;
  description?: string;
}

export interface PluginLocaleFieldTranslation {
  label?: string;
  hint?: string;
  requiredHint?: string;
  placeholder?: string;
  suffix?: string;
  presets?: string[];
  options?: Record<string, PluginLocaleOptionTranslation>;
}

export interface PluginLocaleBundle {
  name?: string;
  description?: string;
  credential?: {
    label?: string;
  };
  sponsor?: {
    badge?: string;
    summary?: string;
    highlights?: string[];
    perks?: string | { title?: string; description?: string };
    links?: Record<string, string> | string[];
  };
  provider?: {
    presetModels?: Record<string, string | { name?: string }>;
  };
  models?: Record<string, { name?: string; shortName?: string; description?: string }>;
  uiSchema?: {
    modelSelector?: {
      label?: string;
      familyLabel?: string;
      familyDescription?: string;
      facets?: Record<string, { label?: string }>;
      facetOptions?: Record<string, Record<string, PluginLocaleOptionTranslation>>;
    };
    fields?: Record<string, PluginLocaleFieldTranslation>;
  };
}

export interface InstalledPlugin {
  id: string;
  name: string;
  version: string;
  kind: string;
  capabilities?: PluginCapability[];
  description: string;
  author: string;
  homepage: string;
  outputs: string[];
  credential: PluginCredentialSpec;
  permissions?: {
    hosts: string[];
  };
  sponsor?: PluginSponsorInfo | null;
  provider?: PluginProviderProfile | null;
  media: Partial<Record<MediaKind, { maxCount: number }>>;
  models: PluginModelInfo[];
  uiSchema: PluginUiSchema | null;
  locales?: Record<string, PluginLocaleBundle>;
}

export type VideoInstalledPlugin = InstalledPlugin & { uiSchema: PluginUiSchema };

function pickPluginLocaleBundle(
  locales: Record<string, PluginLocaleBundle> | undefined,
  locale: Locale,
): PluginLocaleBundle | null {
  if (!locales) return null;
  if (locales[locale]) return locales[locale];
  const base = locale.split('-')[0].toLowerCase();
  const matchedKey = Object.keys(locales).find(
    key => key.toLowerCase() === locale.toLowerCase() || key.toLowerCase() === base,
  );
  return matchedKey ? locales[matchedKey] : null;
}

const SYNTHESIZED_FIELD_DEFAULTS_EN: Record<string, { label?: string; hint?: string; requiredHint?: string; placeholder?: string; suffix?: string }> = {
  '模型': { label: 'Model' },
  '模型选择': { label: 'Model Selection' },
  '生成模式': { label: 'Generation Mode' },
  '画面比例': { label: 'Aspect Ratio' },
  '视频时长': { label: 'Duration', suffix: 's' },
  '参考图片': { label: 'Reference Images', hint: 'Drag & drop reference images to guide composition or character consistency' },
  '参考视频': { label: 'Reference Videos', hint: 'Video clips for camera movement or motion reference' },
  '参考音频': { label: 'Reference Audios', hint: 'Audio tracks for rhythm or soundtrack alignment' },
  '画面描述': {
    label: 'Prompt',
    placeholder: 'Describe the subject, motion, lighting, and camera movement...',
    requiredHint: 'Please enter a video prompt',
  },
};

function translateSynthesizedText(value: string | undefined, locale: Locale): string | undefined {
  if (!value || locale === 'zh-CN') return value;
  if (value === '秒') return 's';
  const matchSec = value.match(/^(\d+)\s*秒$/);
  if (matchSec) return `${matchSec[1]}s`;
  const ratioMap: Record<string, { label: string; description: string }> = {
    '16:9 横屏': { label: '16:9 Landscape', description: 'Desktop, TV & widescreen video' },
    '9:16 竖屏': { label: '9:16 Portrait', description: 'Vertical mobile & short-form video' },
    '1:1 方形': { label: '1:1 Square', description: 'Social avatars & square framing' },
    '4:3 标准': { label: '4:3 Standard', description: 'Classic display ratio' },
    '3:4 竖版': { label: '3:4 Vertical', description: 'E-commerce & poster framing' },
    '21:9 宽画幅': { label: '21:9 Ultrawide', description: 'Cinematic widescreen' },
  };
  if (ratioMap[value]) return ratioMap[value].label;
  for (const entry of Object.values(ratioMap)) {
    if (value === entry.description) return entry.description;
  }
  return value;
}

/**
 * Return a localized view of an installed plugin for the active UI locale.
 * Reads `plugin.locales[locale]` first and falls back to manifest/ui.schema originals.
 */
export function localizePlugin<T extends InstalledPlugin>(plugin: T, locale: Locale = getLocale()): T {
  const bundle = pickPluginLocaleBundle(plugin.locales, locale);
  if (!bundle && locale === 'zh-CN') return plugin;

  const localizedSponsor: PluginSponsorInfo | null | undefined = plugin.sponsor
    ? {
        ...plugin.sponsor,
        badge: bundle?.sponsor?.badge ?? plugin.sponsor.badge,
        summary: bundle?.sponsor?.summary ?? plugin.sponsor.summary,
        highlights: Array.isArray(bundle?.sponsor?.highlights)
          ? bundle.sponsor.highlights
          : plugin.sponsor.highlights,
        perks: (() => {
          const orig = plugin.sponsor?.perks;
          const tr = bundle?.sponsor?.perks;
          if (!orig || !tr) return orig;
          if (typeof orig === 'string') return typeof tr === 'string' ? tr : orig;
          if (typeof tr === 'string') return orig;
          return {
            ...orig,
            title: tr.title ?? orig.title,
            description: tr.description ?? orig.description,
          };
        })(),
        links: (() => {
          const orig = plugin.sponsor?.links;
          const tr = bundle?.sponsor?.links;
          if (!orig || !tr) return orig;
          return orig.map((link, index) => ({
            ...link,
            label: Array.isArray(tr) ? (tr[index] ?? link.label) : (tr[link.label] ?? link.label),
          }));
        })(),
      }
    : plugin.sponsor;

  const localizedProvider: PluginProviderProfile | null | undefined =
    plugin.provider && bundle?.provider?.presetModels && plugin.provider.presetModels
      ? {
          ...plugin.provider,
          presetModels: plugin.provider.presetModels.map((preset) => {
            const tr = bundle.provider?.presetModels?.[preset.modelId];
            const translatedName = typeof tr === 'string' ? tr : tr?.name;
            return translatedName ? { ...preset, name: translatedName } : preset;
          }),
        }
      : plugin.provider;

  const localizedModels = plugin.models.map((model) => {
    const tr = bundle?.models?.[model.id];
    if (!tr) return model;
    return {
      ...model,
      name: tr.name ?? model.name,
      shortName: tr.shortName ?? tr.name ?? model.shortName,
      description: tr.description ?? model.description,
    };
  });

  const localizedUiSchema: PluginUiSchema | null = plugin.uiSchema
    ? (() => {
        const schema = plugin.uiSchema;
        const msTr = bundle?.uiSchema?.modelSelector;
        const localizedFacets = schema.modelSelector.facets.map((facet) => {
          const tr = msTr?.facets?.[facet.key];
          const fallbackLabel = locale === 'en' ? SYNTHESIZED_FIELD_DEFAULTS_EN[facet.label]?.label : undefined;
          return {
            ...facet,
            label: tr?.label ?? fallbackLabel ?? facet.label,
          };
        });
        const localizedFacetOptions: Record<string, PluginFacetOption[]> = {};
        for (const [facetKey, options] of Object.entries(schema.modelSelector.facetOptions)) {
          const optMap = msTr?.facetOptions?.[facetKey];
          localizedFacetOptions[facetKey] = options.map((option) => {
            const tr = optMap?.[String(option.value)];
            const origModel = plugin.models.find(m => m.id === String(option.value));
            const modelTr = origModel ? bundle?.models?.[origModel.id] : undefined;
            return {
              ...option,
              label: tr?.label ?? modelTr?.name ?? option.label,
              fullLabel: tr?.fullLabel ?? modelTr?.name ?? option.fullLabel,
              description: tr?.description ?? modelTr?.description ?? option.description,
            };
          });
        }

        const localizedFields = schema.fields.map((field) => {
          const tr = bundle?.uiSchema?.fields?.[field.key];
          const synthFallback = locale === 'en' && field.label ? SYNTHESIZED_FIELD_DEFAULTS_EN[field.label] : undefined;
          return {
            ...field,
            label: tr?.label ?? synthFallback?.label ?? field.label,
            hint: tr?.hint ?? synthFallback?.hint ?? field.hint,
            requiredHint: tr?.requiredHint ?? synthFallback?.requiredHint ?? field.requiredHint,
            placeholder: tr?.placeholder ?? synthFallback?.placeholder ?? field.placeholder,
            suffix: tr?.suffix ?? synthFallback?.suffix ?? translateSynthesizedText(field.suffix, locale),
            presets: Array.isArray(tr?.presets) ? tr.presets : field.presets,
            options: field.options?.map((option) => {
              const optTr = tr?.options?.[String(option.value)];
              return {
                ...option,
                label: optTr?.label ?? translateSynthesizedText(option.label, locale) ?? option.label,
                description: optTr?.description ?? option.description,
              };
            }),
          };
        });

        const selectorLabelFallback = locale === 'en' && schema.modelSelector.label
          ? SYNTHESIZED_FIELD_DEFAULTS_EN[schema.modelSelector.label]?.label
          : undefined;
        return {
          ...schema,
          modelSelector: {
            ...schema.modelSelector,
            label: msTr?.label ?? selectorLabelFallback ?? schema.modelSelector.label,
            familyLabel: msTr?.familyLabel ?? bundle?.name ?? schema.modelSelector.familyLabel,
            familyDescription: msTr?.familyDescription ?? bundle?.description ?? schema.modelSelector.familyDescription,
            facets: localizedFacets,
            facetOptions: localizedFacetOptions,
          },
          fields: localizedFields,
        };
      })()
    : null;

  return {
    ...plugin,
    name: bundle?.name ?? plugin.name,
    description: bundle?.description ?? plugin.description,
    credential: {
      ...plugin.credential,
      label: bundle?.credential?.label ?? plugin.credential.label,
    },
    sponsor: localizedSponsor,
    provider: localizedProvider,
    models: localizedModels,
    uiSchema: localizedUiSchema,
  };
}

export function resolvePluginCapabilities(
  plugin: Pick<InstalledPlugin, 'kind' | 'capabilities'>,
): PluginCapability[] {
  if (Array.isArray(plugin.capabilities) && plugin.capabilities.length > 0) {
    return plugin.capabilities.filter(
      (cap): cap is PluginCapability => cap === 'text' || cap === 'image' || cap === 'video',
    );
  }
  if (plugin.kind === 'text') return ['text'];
  if (plugin.kind === 'image') return ['image'];
  if (plugin.kind === 'provider') return ['text', 'image'];
  return ['video'];
}

export function pluginSupportsCapability(
  plugin: Pick<InstalledPlugin, 'kind' | 'capabilities'>,
  capability: PluginCapability,
): boolean {
  return resolvePluginCapabilities(plugin).includes(capability);
}

export function getVideoPlugins(plugins: InstalledPlugin[]): VideoInstalledPlugin[] {
  return plugins.filter(
    (plugin): plugin is VideoInstalledPlugin =>
      pluginSupportsCapability(plugin, 'video') && Boolean(plugin.uiSchema),
  );
}

export function getModelProviderPlugins(plugins: InstalledPlugin[]): InstalledPlugin[] {
  return plugins.filter(
    (plugin) => pluginSupportsCapability(plugin, 'text') || pluginSupportsCapability(plugin, 'image'),
  );
}

function parseHostname(url: string): string {
  try {
    return new URL(String(url || '').trim()).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function pluginAllowsHostname(plugin: InstalledPlugin, hostname: string): boolean {
  if (!hostname) return false;
  const host = hostname.toLowerCase();
  const declared = Array.isArray(plugin.permissions?.hosts)
    ? plugin.permissions.hosts.map((h) => h.toLowerCase())
    : [];
  if (declared.includes(host)) return true;
  const fallbackHost = parseHostname(plugin.credential.defaultBaseUrl);
  return Boolean(fallbackHost && fallbackHost === host);
}

export function isPluginBaseUrlEditable(
  plugin: Pick<InstalledPlugin, 'credential'> | null | undefined,
): boolean {
  if (!plugin) return true;
  if (typeof plugin.credential.baseUrlEditable === 'boolean') {
    return plugin.credential.baseUrlEditable;
  }
  return !plugin.credential.defaultBaseUrl?.trim();
}

export function findMatchingPluginForUrl(
  plugins: InstalledPlugin[],
  baseUrl: string,
  requiredCapabilities?: PluginCapability[],
): InstalledPlugin | null {
  const host = parseHostname(baseUrl);
  if (!host) return null;
  for (const plugin of plugins) {
    if (requiredCapabilities && requiredCapabilities.length > 0) {
      const caps = resolvePluginCapabilities(plugin);
      if (!requiredCapabilities.some((cap) => caps.includes(cap))) continue;
    }
    if (pluginAllowsHostname(plugin, host)) return plugin;
  }
  return null;
}

/** 表单值：facet 取值 + 字段取值 */
export type FacetValues = Record<string, string | number>;
export interface PluginShot { prompt: string; time: number }
export type FieldValues = Record<string, string | number | boolean | PluginShot[]>;
/** 素材字段的已上传 URL（提交时用）或待上传项（编辑时用），按字段 key 分组 */
export type MediaValues<T> = Record<string, T[]>;

/** 条件求值的作用域：facet 与字段值合在一起，条件里两者都能引用。 */
export function buildScope(facets: FacetValues, fields: FieldValues, counts?: Record<string, number>): Record<string, unknown> {
  const scope: Record<string, unknown> = { ...fields, ...facets };
  if (counts) for (const [key, count] of Object.entries(counts)) scope[`$media.${key}`] = count;
  return scope;
}

export function matchCondition(condition: FacetCondition | undefined, scope: Record<string, unknown>): boolean {
  if (!condition) return true;
  for (const [key, values] of Object.entries(condition)) {
    if (!Array.isArray(values)) continue;
    const actual = key.startsWith('$media.') ? scope[key] ?? 0 : scope[key];
    if (!values.some(value => String(value) === String(actual))) return false;
  }
  return true;
}

export function isFieldVisible(field: PluginField, scope: Record<string, unknown>): boolean {
  return matchCondition(field.showIf, scope) && !(field.hideIf && matchCondition(field.hideIf, scope));
}

export function resolveField(field: PluginField, scope: Record<string, unknown>): PluginField {
  return field.rules?.reduce<PluginField>((current, rule) => matchCondition(rule.when, scope) ? { ...current, ...rule } : current, field) ?? field;
}

export function isAdvancedField(field: PluginField): boolean {
  return field.advanced === true || ['scenes', 'keyframes', 'integer', 'task-id'].includes(field.type);
}

export function isFieldRequired(field: PluginField, scope: Record<string, unknown>): boolean {
  if (field.required === true) return true;
  if (!field.requiredIf) return false;
  return matchCondition(field.requiredIf, scope);
}

export function isOptionAvailable(option: PluginFieldOption, scope: Record<string, unknown>): boolean {
  return matchCondition(option.availableWhen, scope);
}

/** 素材字段在当前 facet 下的名额上限。0 表示该组合不支持这类素材，界面上直接隐藏。 */
export function resolveMaxCount(field: PluginField, facets: FacetValues): number {
  const max = field.maxCount;
  if (typeof max === 'number') return Number.isInteger(max) ? max : 0;
  if (max && typeof max === 'object') {
    const value = max.values[String(facets[max.byFacet])];
    if (Number.isInteger(value)) return value;
    return Number.isInteger(max.default) ? (max.default as number) : 0;
  }
  return 0;
}

/**
 * facet 组合 → 模型 ID。组合不存在时返回 null。
 * variants 是数据，因此新增一个「漫画版 1080P」只需要给插件加一行。
 */
export function resolveModel(schema: PluginUiSchema, facets: FacetValues): string | null {
  const keys = schema.modelSelector.facets.map(facet => facet.key);
  const match = schema.modelSelector.variants.find(variant =>
    keys.every(key => String(variant[key]) === String(facets[key])));
  return match ? match.model : null;
}

/**
 * 某个 facet 在「排在它前面的 facet 保持当前取值」的前提下还有哪些取值可选。
 *
 * 只用前面的 facet 做约束，不用后面的：facet 的申报顺序就是选择的先后顺序，
 * 选中漫画版后分辨率里不该出现 1080P；反过来，当前分辨率是 1080P 也不该让
 * 漫画版这个档位变得不可选——那会让用户永远选不进去。
 */
export function availableFacetValues(
  schema: PluginUiSchema,
  facetKey: string,
  facets: FacetValues,
): (string | number)[] {
  const keys = schema.modelSelector.facets.map(facet => facet.key);
  const index = keys.indexOf(facetKey);
  const precedingKeys = index > 0 ? keys.slice(0, index) : [];
  const seen = new Set<string>();
  const result: (string | number)[] = [];
  // 按 facetOptions 的申报顺序输出，保证界面上的顺序由插件作者决定
  const declared = schema.modelSelector.facetOptions[facetKey] || [];
  for (const option of declared) {
    const exists = schema.modelSelector.variants.some(variant =>
      String(variant[facetKey]) === String(option.value)
      && precedingKeys.every(key => String(variant[key]) === String(facets[key])));
    if (exists && !seen.has(String(option.value))) {
      seen.add(String(option.value));
      result.push(option.value);
    }
  }
  return result;
}

/** 某个 facet 的全部申报取值（不受其它 facet 约束），用于「档位」这种一级选择。 */
export function allFacetOptions(schema: PluginUiSchema, facetKey: string): PluginFacetOption[] {
  return schema.modelSelector.facetOptions[facetKey] || [];
}

export function findFacetOption(
  schema: PluginUiSchema,
  facetKey: string,
  value: string | number | undefined,
): PluginFacetOption | undefined {
  return allFacetOptions(schema, facetKey).find(option => String(option.value) === String(value));
}

/**
 * 收敛 facet 组合：按申报顺序逐个检查，取值在「前面的 facet 已定」的前提下
 * 不再存在时落回第一个可用值。
 *
 * 顺序很重要：先定档位再定分辨率，所以「原版 1080P → 漫画版」应该改分辨率，
 * 而不是把用户刚选的漫画版改回原版。
 */
export function coerceFacets(schema: PluginUiSchema, facets: FacetValues): FacetValues {
  const next: FacetValues = { ...facets };
  for (const facet of schema.modelSelector.facets) {
    const available = availableFacetValues(schema, facet.key, next);
    if (available.length === 0) continue;
    if (!available.some(value => String(value) === String(next[facet.key]))) {
      next[facet.key] = available[0];
    }
  }
  return next;
}

/** 默认 facet 取值：每个 facet 取第一个仍然可用的申报值。 */
export function defaultFacets(schema: PluginUiSchema): FacetValues {
  const facets: FacetValues = {};
  for (const facet of schema.modelSelector.facets) {
    const declared = allFacetOptions(schema, facet.key);
    if (declared.length > 0) facets[facet.key] = declared[0].value;
  }
  return coerceFacets(schema, facets);
}

/** 由模型 ID 反查 facet 组合，用于历史记录的「重用参数」。 */
export function facetsFromModel(schema: PluginUiSchema, model: string): FacetValues | null {
  const variant = schema.modelSelector.variants.find(item => item.model === model);
  if (!variant) return null;
  const facets: FacetValues = {};
  for (const facet of schema.modelSelector.facets) {
    facets[facet.key] = variant[facet.key];
  }
  return facets;
}

/** 字段的默认值：声明了 default 就用它，select 类回落到第一个可用选项。 */
export function defaultFieldValues(schema: PluginUiSchema, facets: FacetValues): FieldValues {
  const fields: FieldValues = {};
  for (const field of schema.fields) {
    if (field.type === 'media' || isAdvancedField(field) || field.key === schema.upgrade?.idField) continue;
    if (field.default !== undefined) {
      fields[field.key] = field.default;
      continue;
    }
    if (field.type === 'switch') {
      fields[field.key] = false;
      continue;
    }
    if ((field.type === 'select' || field.type === 'select-grid') && field.options?.length) {
      const scope = buildScope(facets, fields);
      const first = field.options.find(option => isOptionAvailable(option, scope));
      if (first) fields[field.key] = first.value;
      continue;
    }
    if (field.type === 'text' || field.type === 'textarea') fields[field.key] = '';
  }
  return coerceFieldValues(schema, facets, fields);
}

/**
 * facet 变化后收敛字段值：当前取值在新组合下不可选时，落到第一个可选项。
 * 不这么做的话，切到量化版后「首尾帧」会留在表单里，提交时才被后端拒绝。
 */
export function coerceFieldValues(
  schema: PluginUiSchema,
  facets: FacetValues,
  fields: FieldValues,
): FieldValues {
  const next: FieldValues = { ...fields };
  for (const field of schema.fields) {
    const scope = buildScope(facets, next);
    if (isAdvancedField(field)) {
      if (!isFieldVisible(field, scope)) continue;
      if (next[field.key] === undefined && field.default !== undefined) next[field.key] = field.default;
      if (field.required && (field.type === 'scenes' || field.type === 'keyframes') && !Array.isArray(next[field.key])) {
        next[field.key] = [{ prompt: '', time: field.min ?? 0 }];
      }
    }
    if (field.type !== 'select' && field.type !== 'select-grid') continue;
    const options = field.options || [];
    const current = options.find(option => String(option.value) === String(next[field.key]));
    if (current && isOptionAvailable(current, scope)) continue;
    const fallback = options.find(option => isOptionAvailable(option, scope));
    if (fallback) next[field.key] = fallback.value;
  }
  return next;
}

/** 当前组合下该字段有哪些可选项 */
export function visibleOptions(field: PluginField, scope: Record<string, unknown>): PluginFieldOption[] {
  return (field.options || []).filter(option => isOptionAvailable(option, scope));
}

export interface ResolvedMediaField {
  field: PluginField;
  maxCount: number;
  required: boolean;
}

/** 当前组合下要显示的素材槽（maxCount 为 0 的直接不显示）。 */
export function resolvedMediaFields(
  schema: PluginUiSchema,
  facets: FacetValues,
  fields: FieldValues,
): ResolvedMediaField[] {
  const scope = buildScope(facets, fields);
  const result: ResolvedMediaField[] = [];
  for (const definition of schema.fields) {
    if (definition.type !== 'media') continue;
    const field = resolveField(definition, scope);
    if (!isFieldVisible(field, scope)) continue;
    const maxCount = resolveMaxCount(field, facets);
    if (maxCount <= 0) continue;
    const active = field.durationLimit && !matchCondition(field.durationLimit.when, scope) ? { ...field, durationLimit: undefined } : field;
    result.push({ field: active, maxCount, required: isFieldRequired(field, scope) });
  }
  return result;
}

/** 按 layout 顺序取出要放进工具栏的字段（`$model` / `$<facetKey>` 由调用方渲染）。 */
export function toolbarEntries(schema: PluginUiSchema): string[] {
  if (schema.layout?.toolbar?.length) return schema.layout.toolbar;
  const facetKeys = schema.modelSelector.facets.slice(1).map(facet => `$${facet.key}`);
  const fieldKeys = schema.fields
    .filter(field => !isAdvancedField(field) && (field.type === 'select' || field.type === 'select-grid'))
    .map(field => field.key);
  return ['$model', ...facetKeys, ...fieldKeys];
}

/** 按 layout 顺序取出要放进主体区的字段 key。 */
export function bodyEntries(schema: PluginUiSchema): string[] {
  if (schema.layout?.body?.length) return schema.layout.body;
  return schema.fields
    .filter(field => !isAdvancedField(field) && field.key !== schema.upgrade?.idField && ['media', 'text', 'textarea', 'switch'].includes(field.type))
    .map(field => field.key);
}

export function findField(schema: PluginUiSchema, key: string): PluginField | undefined {
  return schema.fields.find(field => field.key === key);
}

export function findModel(plugin: InstalledPlugin, modelId: string): PluginModelInfo | undefined {
  return plugin.models.find(model => model.id === modelId);
}

/**
 * 估算这一单的价格。按秒计费时数量取 `priceQuantityField` 指定的字段。
 * 插件没申报价格就返回 null，界面上整个价格标签不渲染，而不是显示 ¥0.00。
 */
export function estimateCost(
  plugin: InstalledPlugin,
  modelId: string,
  fields: FieldValues,
  facets?: FacetValues,
): number | null {
  const price = findModel(plugin, modelId)?.price;
  if (!price || !Number.isFinite(price.amount)) return null;
  if (price.unit === 'per-call') return Number(price.amount.toFixed(2));
  const key = plugin.uiSchema?.priceQuantityField;
  const shots = plugin.uiSchema?.fields.find(field => field.type === 'scenes' && isFieldVisible(field, buildScope(facets ?? {}, fields)));
  const scenes = shots && fields[shots.key];
  const quantity = Array.isArray(scenes) ? scenes.reduce((total, shot) => total + shot.time, 0) : key ? Number(fields[key]) : NaN;
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  return Number((price.amount * quantity).toFixed(2));
}

/** 「标签 + 取值」一条参数快照。 */
export interface SchemaParamChip {
  label: string;
  value: string;
}

/**
 * 当前 facet/字段组合的可读快照：全部 facet + 当前可见的选项类字段。
 * 宿主工作台冻结历史记录、画布生成预览都用这一份，避免两处各写一套标签拼接。
 */
export function summarizeSchemaParams(
  plugin: InstalledPlugin,
  facets: FacetValues,
  fields: FieldValues,
): SchemaParamChip[] {
  const schema = plugin.uiSchema;
  if (!schema) return [];
  const chips: SchemaParamChip[] = [];
  for (const facet of schema.modelSelector.facets) {
    const option = findFacetOption(schema, facet.key, facets[facet.key]);
    chips.push({
      label: facet.label,
      value: option?.fullLabel || option?.label || String(facets[facet.key] ?? ''),
    });
  }
  const scope = buildScope(facets, fields);
  for (const field of schema.fields) {
    if (!isFieldVisible(field, scope)) continue;
    const value = fields[field.key];
    if (Array.isArray(value)) {
      const duration = field.type === 'scenes' ? ` · ${value.reduce((total, shot) => total + shot.time, 0)}s` : '';
      chips.push({ label: field.label || field.key, value: `${value.length} × ${field.label || field.key}${duration}` });
    }
    if (field.type === 'integer' && typeof value === 'number') chips.push({ label: field.label || field.key, value: String(value) });
    if (field.type !== 'select' && field.type !== 'select-grid') continue;
    const option = (field.options || []).find(item => String(item.value) === String(fields[field.key]));
    if (!option) continue;
    chips.push({
      label: field.label || field.key,
      value: `${option.label}${field.suffix && !option.label.endsWith(field.suffix) ? field.suffix : ''}`,
    });
  }
  return chips;
}

/** 校验结果：能提交时 reason 为 null。 */
export interface SubmitCheck {
  ok: boolean;
  reason: string | null;
}

/**
 * 提交前的即时校验，与后端 validateAndNormalizeInput 同一套规则。
 * 只用于禁用按钮和给提示，真正的把关在后端。
 */
export function checkSubmittable(
  schema: PluginUiSchema,
  facets: FacetValues,
  fields: FieldValues,
  mediaCounts: Record<string, number>,
  locale: Locale = getLocale(),
): SubmitCheck {
  if (!resolveModel(schema, facets)) {
    return { ok: false, reason: translate(locale, 'plugins.validation.noMatchingModel') };
  }
  const scope = buildScope(facets, fields, mediaCounts);
  for (const definition of schema.fields) {
    const field = resolveField(definition, scope);
    if (!isFieldVisible(field, scope)) continue;
    const label = field.label || field.key;
    const required = isFieldRequired(field, scope);
    const value = fields[field.key];
    if (field.type === 'integer') {
      if ((value === undefined || value === '') && !required) continue;
      if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < field.min! || value > field.max!) {
        return { ok: false, reason: `${label} · ${field.min}–${field.max}` };
      }
    }
    if (field.type === 'scenes' || field.type === 'keyframes') {
      if (value === undefined && !required) continue;
      if (!Array.isArray(value) || !value.length || (typeof field.maxCount === 'number' && value.length > field.maxCount)) {
        return { ok: false, reason: translate(locale, 'plugins.validation.fieldRequired', { label }) };
      }
      const seconds = Number(fields[field.durationField!]);
      for (const [index, shot] of value.entries()) {
        const title = `${label} ${index + 1}`;
        if (!shot.prompt.trim()) return { ok: false, reason: translate(locale, 'plugins.validation.fieldRequired', { label: title }) };
        if (field.maxLength && shot.prompt.length > field.maxLength) return { ok: false, reason: translate(locale, 'plugins.validation.fieldMaxLength', { label: title, max: field.maxLength }) };
        if (field.type === 'scenes') {
          if (!Number.isInteger(shot.time) || shot.time < field.min! || shot.time > field.max!) return { ok: false, reason: `${title} · ${field.min}–${field.max}s` };
        } else if (!Number.isFinite(shot.time) || shot.time < 0 || !(shot.time < seconds) || (index > 0 && shot.time <= value[index - 1].time)) {
          return { ok: false, reason: locale === 'en' ? `${title} · Times must increase and stay below ${seconds}s` : `${title} · 时间点须递增且小于 ${seconds} 秒` };
        }
      }
    }

    if (field.type === 'select' || field.type === 'select-grid') {
      const option = (field.options ?? []).find(item => String(item.value) === String(fields[field.key]));
      if (!option || !isOptionAvailable(option, scope)) {
        return { ok: false, reason: `${label} · ${translate(locale, 'plugins.optionUnavailable')}` };
      }
      continue;
    }

    if (field.type === 'media') {
      const maxCount = resolveMaxCount(field, facets);
      const count = mediaCounts[field.key] || 0;
      if (maxCount <= 0) continue;
      if (count > maxCount) {
        return { ok: false, reason: translate(locale, 'plugins.validation.mediaTooMany', { label, max: maxCount }) };
      }
      if (required && count === 0) {
        return { ok: false, reason: translate(locale, 'plugins.validation.mediaRequired', { label }) };
      }
      continue;
    }
    if (field.type === 'text' || field.type === 'textarea' || field.type === 'task-id') {
      const text = typeof fields[field.key] === 'string' ? String(fields[field.key]).trim() : '';
      if (required && text === '') {
        return { ok: false, reason: translate(locale, 'plugins.validation.fieldRequired', { label }) };
      }
      if (field.maxLength && text.length > field.maxLength) {
        return { ok: false, reason: translate(locale, 'plugins.validation.fieldMaxLength', { label, max: field.maxLength }) };
      }
    }
  }
  return { ok: true, reason: null };
}
