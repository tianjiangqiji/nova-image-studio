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

const plugin = loadPlugin('ccode') as VideoInstalledPlugin;
const schema = plugin.uiSchema;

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
    expect(defaultFacets(schema)).toEqual({ tier: 'seedance-2.5', resolution: '480P' });
  });

  it('同一个模型支持多个分辨率，非法组合返回 null', () => {
    expect(resolveModel(schema, { tier: 'wan-4', resolution: '480P' })).toBe('wan-4');
    expect(resolveModel(schema, { tier: 'wan-4', resolution: '1080P' })).toBe('wan-4');
    expect(resolveModel(schema, { tier: 'seedance-2.5-flash', resolution: '1080P' })).toBeNull();
  });

  it('可选分辨率随档位收窄', () => {
    expect(availableFacetValues(schema, 'resolution', { tier: 'seedance-2.0' })).toEqual(['480P', '720P', '1080P', '4K']);
    expect(availableFacetValues(schema, 'resolution', { tier: 'wan-3' })).toEqual(['480P', '720P', '1080P']);
    expect(availableFacetValues(schema, 'resolution', { tier: 'seedance-2.5-flash' })).toEqual(['480P', '720P']);
  });

  it('切档位时保留仍可用的分辨率，失效时回到最低档', () => {
    expect(coerceFacets(schema, { tier: 'wan-3', resolution: '4K' }))
      .toEqual({ tier: 'wan-3', resolution: '480P' });
    expect(coerceFacets(schema, { tier: 'wan-3', resolution: '1080P' }))
      .toEqual({ tier: 'wan-3', resolution: '1080P' });
  });

  it('只给模型 ID 时反查默认 facet', () => {
    expect(facetsFromModel(schema, 'wan-4')).toEqual({ tier: 'wan-4', resolution: '480P' });
    expect(facetsFromModel(schema, 'minimax-h3-original-768p')).toBeNull();
  });
});

describe('字段默认值与收敛', () => {
  it('默认值取 schema 申报的 default', () => {
    expect(defaultFieldValues(schema, { tier: 'wan-4', resolution: '480P' }))
      .toEqual({ mode: 'multi-reference', aspectRatio: '9:16', seconds: 5, prompt: '' });
  });

  it('切到 Seedance 时收敛首尾帧，保留可用时长', () => {
    const before: FieldValues = { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 8, prompt: 'p' };
    const after = coerceFieldValues(schema, { tier: 'seedance-2.0', resolution: '1080P' }, before);
    expect(after.mode).toBe('multi-reference');
    expect(after.seconds).toBe(8);
  });

  it('Wan 4 保留首尾帧模式和 45 秒参数', () => {
    const before: FieldValues = { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 45, prompt: 'p' };
    expect(coerceFieldValues(schema, { tier: 'wan-4', resolution: '1080P' }, before)).toEqual(before);
  });
});

describe('素材槽', () => {
  it('Wan 3 和 Wan 4 全能参考显示三类素材及各自上限', () => {
    const fields: FieldValues = { mode: 'multi-reference' };
    const wan3 = resolvedMediaFields(schema, { tier: 'wan-3', resolution: '720P' }, fields);
    expect(wan3.map(slot => slot.field.key)).toEqual(['multiImage', 'multiVideo', 'multiAudio']);
    expect(wan3.map(slot => slot.maxCount)).toEqual([10, 5, 5]);
    const wan4 = resolvedMediaFields(schema, { tier: 'wan-4', resolution: '720P' }, fields);
    expect(wan4.map(slot => slot.maxCount)).toEqual([50, 10, 10]);
  });

  it('Wan 4 首尾帧模式只显示两帧槽，首帧必填', () => {
    const facets = { tier: 'wan-4', resolution: '1080P' };
    const fields: FieldValues = { mode: 'first-last-frame', aspectRatio: '16:9', seconds: 6, prompt: '过渡' };
    const slots = resolvedMediaFields(schema, facets, fields);
    expect(slots.map(slot => [slot.field.key, slot.required])).toEqual([['firstFrame', true], ['lastFrame', false]]);
    expect(checkSubmittable(schema, facets, fields, {}).reason).toContain('首帧');
    expect(checkSubmittable(schema, facets, fields, { firstFrame: 1 }).ok).toBe(true);
  });

  it('maxCount 的 byFacet 映射缺省时落到 default', () => {
    const videoField = schema.fields.find(field => field.key === 'multiVideo')!;
    expect(resolveMaxCount(videoField, { tier: 'wan-3' })).toBe(5);
    expect(resolveMaxCount(videoField, {})).toBe(0);
  });
});

describe('提交校验', () => {
  it('根据续写来源切换素材必填和上游任务 ID，时间线不能超出时长', () => {
    const facets = { tier: 'muse-video', resolution: '720P' };
    const base = { ...defaultFieldValues(schema, facets), prompt: '原片' };
    const upload = coerceFieldValues(schema, facets, { ...base, mode: 'extend' });
    const source = coerceFieldValues(schema, facets, { ...upload, extendSource: 'task' });
    expect(checkSubmittable(schema, facets, upload, {}).ok).toBe(false);
    expect(checkSubmittable(schema, facets, upload, { multiVideo: 1 }).ok).toBe(true);
    expect(checkSubmittable(schema, facets, upload, { multiVideo: 2 }).ok).toBe(false);
    expect(resolvedMediaFields(schema, facets, source).some(slot => slot.field.kind === 'videos')).toBe(false);
    expect(checkSubmittable(schema, facets, source, {}).ok).toBe(false);
    expect(checkSubmittable(schema, facets, { ...source, previousTaskId: 'task-1' }, {}).ok).toBe(true);
    const timeline = { ...base, arrangement: 'keyframes', keyframes: [{ time: 4.5, prompt: '下一幕' }] };
    expect(checkSubmittable(schema, facets, timeline, {}).ok).toBe(true);
    expect(checkSubmittable(schema, facets, { ...timeline, seconds: 4 }, {}).ok).toBe(false);
  });

  it('只在单首帧和有效分镜时允许空主提示词', () => {
    const grok = { tier: 'grok-imagine-video-1.5', resolution: '720P' };
    const frames = { ...defaultFieldValues(schema, grok), mode: 'first-last-frame' };
    expect(checkSubmittable(schema, grok, frames, { firstFrame: 1 }).ok).toBe(true);
    expect(checkSubmittable(schema, grok, frames, { firstFrame: 1, lastFrame: 1 }).ok).toBe(false);
    const muse = { tier: 'muse-video', resolution: '1080P' };
    const scenes = { ...defaultFieldValues(schema, muse), arrangement: 'scenes', scenes: [{ time: 4, prompt: '片头' }] };
    expect(checkSubmittable(schema, muse, scenes, {}).ok).toBe(true);
    expect(checkSubmittable(schema, muse, { ...scenes, scenes: [] }, {}).ok).toBe(false);
  });

  const facets: FacetValues = { tier: 'wan-4', resolution: '1080P' };
  const fields: FieldValues = { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: '一只猫' };

  it('齐全时可提交，提示词为空时给出可读原因', () => {
    expect(checkSubmittable(schema, facets, fields, {})).toEqual({ ok: true, reason: null });
    expect(checkSubmittable(schema, facets, { ...fields, prompt: '  ' }, {}).reason).toContain('提示词');
  });

  it('分辨率、模式和成片时长遵循模型能力', () => {
    expect(checkSubmittable(schema, { ...facets, resolution: '4K' }, fields, {}).ok).toBe(false);
    expect(checkSubmittable(schema, facets, { ...fields, seconds: 3 }, {}).ok).toBe(false);
    expect(checkSubmittable(schema, facets, { ...fields, seconds: 4 }, {}).ok).toBe(true);
    expect(checkSubmittable(schema, facets, { ...fields, seconds: 46 }, {}).ok).toBe(false);
    const wan3 = { ...facets, tier: 'wan-3' };
    expect(checkSubmittable(schema, wan3, { ...fields, seconds: 2 }, {}).ok).toBe(false);
    expect(checkSubmittable(schema, wan3, { ...fields, mode: 'first-last-frame' }, { firstFrame: 1 }).ok).toBe(false);
  });

  it('超出名额不可提交', () => {
    expect(checkSubmittable(schema, facets, fields, { multiImage: 50 }).ok).toBe(true);
    expect(checkSubmittable(schema, facets, fields, { multiImage: 51 }).reason).toContain('最多 50');
  });
});

describe('计价与布局', () => {
  it('开源 Ccode 无内置价格，宿主仍能处理其他插件提供的按秒价', () => {
    expect(plugin.models.every(model => model.price === null)).toBe(true);
    expect(estimateCost(plugin, 'wan-4', { seconds: 10 })).toBeNull();
    const pricedPlugin = { ...plugin, models: [{ ...plugin.models[0], price: { unit: 'per-second' as const, amount: 0.1 } }] };
    expect(estimateCost(pricedPlugin, pricedPlugin.models[0].id, { seconds: 10 })).toBe(1);
  });

  it('工具栏顺序来自 layout.toolbar', () => {
    expect(toolbarEntries(schema)).toEqual(['$model', 'mode', '$resolution', 'aspectRatio', 'seconds']);
  });
});

describe('多能力插件与 Ccode 三合一插件包', () => {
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
    expect(resolvePluginCapabilities(plugin)).toEqual(['text', 'image', 'video']);
    expect(resolvePluginCapabilities(textOnlyPlugin)).toEqual(['text', 'image']);
    expect(pluginSupportsCapability(textOnlyPlugin, 'video')).toBe(false);

    const all = [plugin, textOnlyPlugin];
    expect(getVideoPlugins(all).map((p) => p.id)).toEqual(['ccode']);
    expect(getModelProviderPlugins(all).map((p) => p.id)).toEqual(['ccode', 'sponsor-text']);
    expect(findMatchingPluginForUrl(all, 'https://api.ccode.vip/v1', ['text'])?.id).toBe('ccode');
    expect(findMatchingPluginForUrl(all, 'https://api.sponsor.test/v1', ['video'])).toBeNull();
  });

  it('内置供应商 Base URL 默认锁定，仅 manifest 显式允许时才可修改', () => {
    expect(isPluginBaseUrlEditable(plugin)).toBe(false);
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

  it('OrcaRouter 内置单文件供应商插件正确分流文本/图像预设与云端命名空间模型', () => {
    const orca = loadPlugin('orcarouter');
    expect(resolvePluginCapabilities(orca)).toEqual(['text', 'image']);
    expect(pluginSupportsCapability(orca, 'video')).toBe(false);
    expect(isPluginBaseUrlEditable(orca)).toBe(false);
    expect(getVideoPlugins([plugin, orca]).map((p) => p.id)).toEqual(['ccode']);
    expect(getModelProviderPlugins([plugin, orca]).map((p) => p.id)).toEqual(['ccode', 'orcarouter']);

    const draft = createProviderDraftFromPlugin(orca);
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
      orca.provider?.modelRules,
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

