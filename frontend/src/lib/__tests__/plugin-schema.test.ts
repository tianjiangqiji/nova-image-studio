import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFetchedModelSyncPlan, createProviderDraftFromPlugin } from '@/lib/provider-registry';

import {
  availableFacetValues,
  checkSubmittable,
  coerceFacets,
  coerceFieldValues,
  defaultFacets,
  defaultFieldValues,
  estimateCost,
  facetsFromModel,
  findMatchingPluginForUrl,
  getModelProviderPlugins,
  getVideoPlugins,
  isPluginBaseUrlEditable,
  matchCondition,
  pluginSupportsCapability,
  resolveMaxCount,
  resolveModel,
  resolvePluginCapabilities,
  resolvedMediaFields,
  toolbarEntries,
  type FacetValues,
  type FieldValues,
  type InstalledPlugin,
  type PluginUiSchema,
  type VideoInstalledPlugin,
} from '@/lib/plugin-schema';

function loadPlugin(id: string): InstalledPlugin {
  const dir = path.resolve(process.cwd(), '..', 'backend', 'plugins', id);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  let uiSchema: PluginUiSchema | null = null;
  try {
    uiSchema = JSON.parse(readFileSync(path.join(dir, 'ui.schema.json'), 'utf8')) as PluginUiSchema;
  } catch {
    uiSchema = null;
  }
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    kind: manifest.kind ?? 'video',
    capabilities: manifest.capabilities,
    description: manifest.description ?? '',
    author: manifest.author ?? '',
    homepage: manifest.homepage ?? '',
    outputs: manifest.outputs ?? [],
    credential: manifest.credential,
    permissions: manifest.permissions,
    sponsor: manifest.sponsor ?? null,
    provider: manifest.provider ?? null,
    media: manifest.media ?? {},
    models: (manifest.models ?? []).map((model: Record<string, unknown>) => ({
      id: model.id,
      name: model.name,
      shortName: model.shortName ?? model.name,
      description: model.description ?? '',
      price: model.price ?? null,
    })),
    uiSchema,
  } as InstalledPlugin;
}

const yaoxingPlugin = loadPlugin('yaoxing') as VideoInstalledPlugin;
const yaoxingSchema = yaoxingPlugin.uiSchema;

const contractSchema: PluginUiSchema = {
  apiVersion: 1,
  layout: {
    toolbar: ['$model', 'mode', '$resolution', 'aspectRatio', 'seconds'],
    body: ['multiImage', 'multiVideo', 'multiAudio', 'firstFrame', 'lastFrame', 'prompt'],
  },
  modelSelector: {
    facets: [
      { key: 'tier', label: '模型档位' },
      { key: 'resolution', label: '分辨率' },
    ],
    facetOptions: {
      tier: [
        { value: 'seedance-2.5', label: 'Seedance 2.5' },
        { value: 'seedance-2.5-flash', label: 'Seedance 2.5 Flash' },
        { value: 'seedance-2.0', label: 'Seedance 2.0' },
        { value: 'wan-3', label: 'Wan 3' },
        { value: 'wan-4', label: 'Wan 4' },
      ],
      resolution: [
        { value: '480P', label: '480P' },
        { value: '720P', label: '720P' },
        { value: '1080P', label: '1080P' },
        { value: '4K', label: '4K' },
      ],
    },
    variants: [
      { model: 'seedance-2.5', tier: 'seedance-2.5', resolution: '480P' },
      { model: 'seedance-2.5', tier: 'seedance-2.5', resolution: '720P' },
      { model: 'seedance-2.5-flash', tier: 'seedance-2.5-flash', resolution: '480P' },
      { model: 'seedance-2.5-flash', tier: 'seedance-2.5-flash', resolution: '720P' },
      { model: 'seedance-2.0', tier: 'seedance-2.0', resolution: '480P' },
      { model: 'seedance-2.0', tier: 'seedance-2.0', resolution: '720P' },
      { model: 'seedance-2.0', tier: 'seedance-2.0', resolution: '1080P' },
      { model: 'seedance-2.0', tier: 'seedance-2.0', resolution: '4K' },
      { model: 'wan-3', tier: 'wan-3', resolution: '480P' },
      { model: 'wan-3', tier: 'wan-3', resolution: '720P' },
      { model: 'wan-3', tier: 'wan-3', resolution: '1080P' },
      { model: 'wan-4', tier: 'wan-4', resolution: '480P' },
      { model: 'wan-4', tier: 'wan-4', resolution: '720P' },
      { model: 'wan-4', tier: 'wan-4', resolution: '1080P' },
    ],
  },
  fields: [
    {
      key: 'mode',
      type: 'select',
      label: '模式',
      default: 'multi-reference',
      options: [
        { value: 'multi-reference', label: '全能参考' },
        { value: 'first-last-frame', label: '首尾帧', availableWhen: { tier: ['wan-4'] } },
      ],
    },
    {
      key: 'aspectRatio',
      type: 'select-grid',
      label: '比例',
      default: '9:16',
      options: [{ value: '9:16', label: '9:16' }, { value: '16:9', label: '16:9' }],
    },
    {
      key: 'seconds',
      type: 'select-grid',
      label: '时长',
      default: 5,
      options: [
        { value: 2, label: '2', availableWhen: { tier: ['wan-4'] } },
        { value: 5, label: '5' },
        { value: 6, label: '6' },
        { value: 8, label: '8' },
        { value: 45, label: '45', availableWhen: { tier: ['wan-4'] } },
      ],
    },
    {
      key: 'multiImage',
      type: 'media',
      kind: 'images',
      label: '参考图',
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { 'wan-3': 10, 'wan-4': 50 }, default: 0 },
    },
    {
      key: 'multiVideo',
      type: 'media',
      kind: 'videos',
      label: '参考视频',
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { 'wan-3': 5, 'wan-4': 10 }, default: 0 },
    },
    {
      key: 'multiAudio',
      type: 'media',
      kind: 'audios',
      label: '参考音频',
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { 'wan-3': 5, 'wan-4': 10 }, default: 0 },
    },
    {
      key: 'firstFrame',
      type: 'media',
      kind: 'images',
      label: '首帧',
      required: true,
      showIf: { tier: ['wan-4'], mode: ['first-last-frame'] },
      maxCount: 1,
    },
    {
      key: 'lastFrame',
      type: 'media',
      kind: 'images',
      label: '尾帧',
      showIf: { tier: ['wan-4'], mode: ['first-last-frame'] },
      maxCount: 1,
    },
    { key: 'prompt', type: 'textarea', label: '提示词', required: true },
  ],
};

describe('遥星内置插件契约', () => {
  it('默认仅启用全能参考工具栏并校验基础媒体与提示词提交', () => {
    expect(defaultFacets(yaoxingSchema)).toEqual({ tier: 'seedance-2.5', resolution: '480P' });
    expect(toolbarEntries(yaoxingSchema)).toEqual(['$model', '$resolution', 'aspectRatio', 'seconds']);
    const defaults = defaultFieldValues(yaoxingSchema, { tier: 'seedance-2.5', resolution: '480P' });
    expect(defaults).toEqual({ mode: 'multi-reference', aspectRatio: '16:9', seconds: 5, prompt: '' });

    const slots = resolvedMediaFields(yaoxingSchema, { tier: 'seedance-2.5', resolution: '720P' }, defaults);
    expect(slots.map(slot => [slot.field.key, slot.maxCount])).toEqual([
      ['multiImage', 10],
      ['multiVideo', 3],
      ['multiAudio', 3],
    ]);
    expect(checkSubmittable(yaoxingSchema, { tier: 'seedance-2.5', resolution: '720P' }, { ...defaults, prompt: '夜景无人机穿梭' }, {}).ok).toBe(true);
    expect(checkSubmittable(yaoxingSchema, { tier: 'seedance-2.5', resolution: '720P' }, { ...defaults, prompt: 'test' }, { multiImage: 11 }).reason).toContain('最多 10');
  });
});

describe('条件求值', () => {
  it('所有键都要命中，键内任一命中即可', () => {
    expect(matchCondition({ mode: ['a'] }, { mode: 'a' })).toBe(true);
    expect(matchCondition({ mode: ['a', 'b'] }, { mode: 'b' })).toBe(true);
    expect(matchCondition({ mode: ['a'], tier: ['x'] }, { mode: 'a', tier: 'y' })).toBe(false);
    expect(matchCondition(undefined, {})).toBe(true);
  });

  it('比较按字符串进行，数字与数字字符串等价', () => {
    expect(matchCondition({ seconds: [4] }, { seconds: '4' })).toBe(true);
  });
});

describe('facet 与模型', () => {
  it('默认取每个 facet 的第一个可用值', () => {
    expect(defaultFacets(contractSchema)).toEqual({ tier: 'seedance-2.5', resolution: '480P' });
  });

  it('同一个模型支持多个分辨率，非法组合返回 null', () => {
    expect(resolveModel(contractSchema, { tier: 'wan-4', resolution: '480P' })).toBe('wan-4');
    expect(resolveModel(contractSchema, { tier: 'wan-4', resolution: '1080P' })).toBe('wan-4');
    expect(resolveModel(contractSchema, { tier: 'seedance-2.5-flash', resolution: '1080P' })).toBeNull();
  });

  it('可选分辨率随档位收窄', () => {
    expect(availableFacetValues(contractSchema, 'resolution', { tier: 'seedance-2.0' })).toEqual(['480P', '720P', '1080P', '4K']);
    expect(availableFacetValues(contractSchema, 'resolution', { tier: 'wan-3' })).toEqual(['480P', '720P', '1080P']);
    expect(availableFacetValues(contractSchema, 'resolution', { tier: 'seedance-2.5-flash' })).toEqual(['480P', '720P']);
  });

  it('切档位时保留仍可用的分辨率，失效时回到最低档', () => {
    expect(coerceFacets(contractSchema, { tier: 'wan-3', resolution: '4K' }))
      .toEqual({ tier: 'wan-3', resolution: '480P' });
    expect(coerceFacets(contractSchema, { tier: 'wan-3', resolution: '1080P' }))
      .toEqual({ tier: 'wan-3', resolution: '1080P' });
  });

  it('只给模型 ID 时反查默认 facet', () => {
    expect(facetsFromModel(contractSchema, 'wan-4')).toEqual({ tier: 'wan-4', resolution: '480P' });
    expect(facetsFromModel(contractSchema, 'minimax-h3-original-768p')).toBeNull();
  });
});

describe('字段默认值与收敛', () => {
  it('默认值取 schema 申报的 default', () => {
    expect(defaultFieldValues(contractSchema, { tier: 'wan-4', resolution: '480P' }))
      .toEqual({ mode: 'multi-reference', aspectRatio: '9:16', seconds: 5, prompt: '' });
  });

  it('切到 Seedance 时收敛首尾帧，保留可用时长', () => {
    const before: FieldValues = { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 8, prompt: 'p' };
    const after = coerceFieldValues(contractSchema, { tier: 'seedance-2.0', resolution: '1080P' }, before);
    expect(after.mode).toBe('multi-reference');
    expect(after.seconds).toBe(8);
  });

  it('Wan 4 保留首尾帧模式和 45 秒参数', () => {
    const before: FieldValues = { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 45, prompt: 'p' };
    expect(coerceFieldValues(contractSchema, { tier: 'wan-4', resolution: '1080P' }, before)).toEqual(before);
  });
});

describe('素材槽', () => {
  it('Wan 3 和 Wan 4 全能参考显示三类素材及各自上限', () => {
    const fields: FieldValues = { mode: 'multi-reference' };
    const wan3 = resolvedMediaFields(contractSchema, { tier: 'wan-3', resolution: '720P' }, fields);
    expect(wan3.map(slot => slot.field.key)).toEqual(['multiImage', 'multiVideo', 'multiAudio']);
    expect(wan3.map(slot => slot.maxCount)).toEqual([10, 5, 5]);
    const wan4 = resolvedMediaFields(contractSchema, { tier: 'wan-4', resolution: '720P' }, fields);
    expect(wan4.map(slot => slot.maxCount)).toEqual([50, 10, 10]);
  });

  it('Wan 4 首尾帧模式只显示两帧槽，首帧必填', () => {
    const facets = { tier: 'wan-4', resolution: '1080P' };
    const fields: FieldValues = { mode: 'first-last-frame', aspectRatio: '16:9', seconds: 6, prompt: '过渡' };
    const slots = resolvedMediaFields(contractSchema, facets, fields);
    expect(slots.map(slot => [slot.field.key, slot.required])).toEqual([['firstFrame', true], ['lastFrame', false]]);
    expect(checkSubmittable(contractSchema, facets, fields, {}).reason).toContain('首帧');
    expect(checkSubmittable(contractSchema, facets, fields, { firstFrame: 1 }).ok).toBe(true);
  });

  it('maxCount 的 byFacet 映射缺省时落到 default', () => {
    const videoField = contractSchema.fields.find(field => field.key === 'multiVideo')!;
    expect(resolveMaxCount(videoField, { tier: 'wan-3' })).toBe(5);
    expect(resolveMaxCount(videoField, {})).toBe(0);
  });
});

describe('提交校验', () => {
  const facets: FacetValues = { tier: 'wan-4', resolution: '1080P' };
  const fields: FieldValues = { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: '一只猫' };

  it('齐全时可提交，提示词为空时给出可读原因', () => {
    expect(checkSubmittable(contractSchema, facets, fields, {})).toEqual({ ok: true, reason: null });
    expect(checkSubmittable(contractSchema, facets, { ...fields, prompt: '  ' }, {}).reason).toContain('提示词');
  });

  it('分辨率、模式和成片时长遵循模型能力', () => {
    expect(checkSubmittable(contractSchema, { ...facets, resolution: '4K' }, fields, {}).ok).toBe(false);
    expect(checkSubmittable(contractSchema, facets, { ...fields, seconds: 2 }, {}).ok).toBe(true);
    expect(checkSubmittable(contractSchema, facets, { ...fields, seconds: 46 }, {}).ok).toBe(false);
    const wan3 = { ...facets, tier: 'wan-3' };
    expect(checkSubmittable(contractSchema, wan3, { ...fields, seconds: 2 }, {}).ok).toBe(false);
    expect(checkSubmittable(contractSchema, wan3, { ...fields, mode: 'first-last-frame' }, { firstFrame: 1 }).ok).toBe(false);
  });

  it('超出名额不可提交', () => {
    expect(checkSubmittable(contractSchema, facets, fields, { multiImage: 50 }).ok).toBe(true);
    expect(checkSubmittable(contractSchema, facets, fields, { multiImage: 51 }).reason).toContain('最多 50');
  });
});

describe('计价与布局', () => {
  it('遥星插件无内置价格，宿主仍能处理其他插件提供的按秒价', () => {
    expect(yaoxingPlugin.models.every(model => model.price === null)).toBe(true);
    expect(estimateCost(yaoxingPlugin, 'seedance-2.5', { seconds: 10 })).toBeNull();
    const pricedPlugin = { ...yaoxingPlugin, models: [{ ...yaoxingPlugin.models[0], price: { unit: 'per-second' as const, amount: 0.1 } }] };
    expect(estimateCost(pricedPlugin, pricedPlugin.models[0].id, { seconds: 10 })).toBe(1);
  });

  it('工具栏顺序来自 layout.toolbar', () => {
    expect(toolbarEntries(contractSchema)).toEqual(['$model', 'mode', '$resolution', 'aspectRatio', 'seconds']);
  });
});

describe('多能力插件与遥星三合一插件包', () => {
  const textOnlyPlugin: InstalledPlugin = {
    id: 'sponsor-text',
    name: 'Sponsor Text',
    version: '1.0.0',
    kind: 'provider',
    capabilities: ['text', 'image'],
    description: 'Text & Image only sponsor',
    author: 'Sponsor',
    homepage: 'https://sponsor.test',
    outputs: ['text', 'image'],
    credential: { source: 'client', label: 'API Key', defaultBaseUrl: 'https://api.sponsor.test' },
    permissions: { hosts: ['api.sponsor.test'] },
    media: {},
    models: [],
    uiSchema: null,
  };

  it('按能力分组筛选视频插件与模型供应商插件', () => {
    expect(resolvePluginCapabilities(yaoxingPlugin)).toEqual(['text', 'image', 'video']);
    expect(resolvePluginCapabilities(textOnlyPlugin)).toEqual(['text', 'image']);
    expect(pluginSupportsCapability(textOnlyPlugin, 'video')).toBe(false);

    const all = [yaoxingPlugin, textOnlyPlugin];
    expect(getVideoPlugins(all).map((p) => p.id)).toEqual(['yaoxing']);
    expect(getModelProviderPlugins(all).map((p) => p.id)).toEqual(['yaoxing', 'sponsor-text']);
    expect(findMatchingPluginForUrl(all, 'https://www.yaoxingai.best/v1', ['text'])?.id).toBe('yaoxing');
    expect(findMatchingPluginForUrl(all, 'https://api.sponsor.test/v1', ['video'])).toBeNull();
  });

  it('内置供应商 Base URL 默认锁定，仅 manifest 显式允许时才可修改', () => {
    expect(isPluginBaseUrlEditable(yaoxingPlugin)).toBe(false);
    expect(isPluginBaseUrlEditable(textOnlyPlugin)).toBe(false);
    expect(
      isPluginBaseUrlEditable({
        ...textOnlyPlugin,
        credential: { ...textOnlyPlugin.credential, baseUrlEditable: true },
      }),
    ).toBe(true);
    expect(
      isPluginBaseUrlEditable({
        ...textOnlyPlugin,
        credential: { source: 'client', label: 'API Key', defaultBaseUrl: '' },
      }),
    ).toBe(true);
    expect(
      isPluginBaseUrlEditable({
        ...textOnlyPlugin,
        credential: { source: 'client', label: 'API Key', defaultBaseUrl: '', baseUrlEditable: false },
      }),
    ).toBe(false);
  });

  it('多路由供应商插件契约正确分流文本/图像预设与云端命名空间模型', () => {
    const multiProvider: InstalledPlugin = {
      id: 'orcarouter',
      name: 'OrcaRouter',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['text', 'image'],
      description: 'Unified gateway',
      author: 'Orca',
      homepage: 'https://orcarouter.ai',
      outputs: ['text', 'image'],
      credential: { source: 'client', label: 'API Key', defaultBaseUrl: 'https://api.orcarouter.ai/v1', baseUrlEditable: false },
      permissions: { hosts: ['api.orcarouter.ai'] },
      provider: {
        defaultKind: 'openai-compatible',
        listProtocol: 'openai',
        presetModels: [
          { modelId: 'orcarouter/free', name: 'OrcaRouter Free', uses: ['text'], textProtocol: 'openai-chat-completions' },
        ],
        modelRules: [
          { match: 'embedding', ignore: true },
          { match: '^kling/', uses: ['video'] },
          { match: '^openai/tts', uses: ['audio'] },
          { match: '^google/', uses: ['image'], imageProtocol: 'google' },
          { match: '^grok/', uses: ['image'], imageProtocol: 'grok' },
          { match: '^openai/gpt-', uses: ['text'], textProtocol: 'openai-responses' },
          { match: '.*', uses: ['text'], textProtocol: 'openai-chat-completions' },
        ],
      },
      media: {},
      models: [],
      uiSchema: null,
    };

    expect(resolvePluginCapabilities(multiProvider)).toEqual(['text', 'image']);
    expect(pluginSupportsCapability(multiProvider, 'video')).toBe(false);
    expect(isPluginBaseUrlEditable(multiProvider)).toBe(false);
    expect(getVideoPlugins([yaoxingPlugin, multiProvider]).map((p) => p.id)).toEqual(['yaoxing']);
    expect(getModelProviderPlugins([yaoxingPlugin, multiProvider]).map((p) => p.id)).toEqual(['yaoxing', 'orcarouter']);

    const draft = createProviderDraftFromPlugin(multiProvider);
    expect(draft.baseUrl).toBe('https://api.orcarouter.ai/v1');
    expect(draft.models.some((m) => m.modelId === 'orcarouter/free')).toBe(true);

    const plan = buildFetchedModelSyncPlan(
      draft.models,
      [
        'orcarouter/free',
        'openai/gpt-5.4-pro',
        'openai/text-embedding-3-large',
        'google/gemini-3-pro-image-preview',
        'grok/grok-imagine-image',
        'kling/kling-v3',
        'openai/tts-1',
        'anthropic/claude-opus-5',
      ],
      multiProvider.provider?.modelRules,
    );
    expect(plan.added.map((item) => item.entry.modelId)).toEqual([
      'anthropic/claude-opus-5',
      'google/gemini-3-pro-image-preview',
      'grok/grok-imagine-image',
      'kling/kling-v3',
      'openai/gpt-5.4-pro',
      'openai/tts-1',
    ]);
    expect(plan.added.find((i) => i.entry.modelId === 'openai/gpt-5.4-pro')?.entry.textProtocol).toBe('openai-responses');
    expect(plan.added.find((i) => i.entry.modelId === 'anthropic/claude-opus-5')?.entry.textProtocol).toBe('openai-chat-completions');
    expect(plan.added.find((i) => i.entry.modelId === 'grok/grok-imagine-image')?.entry.imageProtocol).toBe('grok');
    expect(plan.added.find((i) => i.entry.modelId === 'kling/kling-v3')?.entry.uses).toEqual(['video']);
    expect(plan.added.find((i) => i.entry.modelId === 'openai/tts-1')?.entry.uses).toEqual(['audio']);
  });
});

