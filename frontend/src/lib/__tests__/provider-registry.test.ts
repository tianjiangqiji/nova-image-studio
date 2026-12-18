import { afterEach, describe, expect, it } from 'vitest';
import {
  addManualProviderModel,
  applyFetchedModelSelection,
  buildFetchedModelSyncPlan,
  compareModelsByPrefix,
  createProviderDraftFromPlugin,
  extractModelPrefix,
  guessModelUses,
  guessTextProtocol,
  mergeFetchedModels,
  migrateLegacyProviders,
  parseUpstreamModelList,
  toggleProviderModelUse,
} from '@/lib/provider-registry';
import { getAspectRatioOptions, getValidOutputSizes, sanitizeLayoutForModel } from '@/lib/model-capabilities';
import type { InstalledPlugin } from '@/lib/plugin-schema';
import {
  BUILTIN_IMAGE_PRESETS,
  deriveImageAndTextModels,
  isSliceCapableImageModel,
  loadRegistry,
  resolveDerivedImagePreset,
  resolveDerivedImageProtocol,
  saveRegistry,
  type ImageModelConfig,
  type TextModelConfig,
} from '@/lib/nova-models';

describe('provider registry', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('parses OpenAI and Gemini /models payloads', () => {
    expect(parseUpstreamModelList({
      data: [{ id: 'gpt-4o-mini' }, { model: 'grok-imagine-image' }, { id: 'gpt-4o-mini' }],
    })).toEqual(['gpt-4o-mini', 'grok-imagine-image']);

    expect(parseUpstreamModelList({
      models: [{ name: 'models/gemini-2.5-flash' }, 'claude-sonnet'],
    })).toEqual(['gemini-2.5-flash', 'claude-sonnet']);
  });

  it('guesses uses from model ids without treating every chat model as image', () => {
    expect(guessModelUses('gpt-4o-mini')).toEqual(['text']);
    expect(guessModelUses('gemini-3-pro-image-preview')).toEqual(['image']);
    expect(guessModelUses('grok-imagine-image')).toEqual(['image']);
    expect(guessModelUses('grok-imagine-edit')).toEqual(['image']);
    expect(guessModelUses('grok-imagine')).toEqual(['text']);
    expect(guessModelUses('grok-4.5')).toEqual(['text']);
    expect(guessModelUses('grok-imagine-video')).toEqual(['video']);
    expect(guessModelUses('sora-2')).toEqual(['video']);
    expect(guessModelUses('whisper-1')).toEqual(['audio']);
  });

  it('classifies both H3 image models as text-to-image while preserving H3 video', () => {
    for (const model of ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed']) {
      expect(guessModelUses(model)).toEqual(['image']);
      const id = resolveDerivedImagePreset('openai-compatible', model, 'gpt-image-2');
      expect(id).toBe('minimax-h3-image');
      expect(resolveDerivedImageProtocol('openai-compatible', model, id)).toBe('openai');
      const preset = BUILTIN_IMAGE_PRESETS[id];
      expect(preset.maxRefImages).toBe(0);
      expect(isSliceCapableImageModel({ ...preset, builtinPreset: id, apiKey: '', modelId: model })).toBe(false);
    }
    expect(guessModelUses('MiniMax-H3-Video')).toEqual(['video']);
    expect(getValidOutputSizes('minimax-h3-image')).toEqual(['auto', '1K', '2K', '4K']);
    const ratios = getAspectRatioOptions('minimax-h3-image', '2K');
    expect(ratios.map(option => option.value)).toEqual(expect.arrayContaining(['auto', '1:1', '16:9', '21:9']));
    expect(ratios.every(option => option.resolution === '2K')).toBe(true);
    expect(sanitizeLayoutForModel('minimax-h3-image', '2K', 'auto')).toEqual({ outputSize: '2K', aspectRatio: 'auto' });
  });

  it('classifies ImagineArt image models as text-to-image, frame as video', () => {
    for (const model of ['imagineart-2.0', 'imagineart-1.5-pro', 'imagineart-1.5']) {
      expect(guessModelUses(model)).toEqual(['image']);
      const id = resolveDerivedImagePreset('openai-compatible', model, 'gpt-image-2');
      expect(id).toBe('imagineart-image');
      expect(resolveDerivedImageProtocol('openai-compatible', model, id)).toBe('openai');
      const preset = BUILTIN_IMAGE_PRESETS[id];
      expect(preset.baseUrl).toBe('https://api.imagine.art');
      expect(preset.maxRefImages).toBe(0);
      expect(isSliceCapableImageModel({ ...preset, builtinPreset: id, apiKey: '', modelId: model })).toBe(false);
    }
    // No text model on ImagineArt, and frame is video, not an image model.
    expect(guessModelUses('imagineart-frame-1.0')).toEqual(['video']);
    expect(getValidOutputSizes('imagineart-image')).toEqual(['auto', '2K']);
    const ratios = getAspectRatioOptions('imagineart-image', '2K');
    expect(ratios.map(option => option.value)).toEqual([
      'auto', '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9',
    ]);
    expect(sanitizeLayoutForModel('imagineart-image', '2K', 'auto')).toEqual({ outputSize: '2K', aspectRatio: 'auto' });

    // A configured 1.5 model must not be offered the 2.0-only ratios.
    const registry = loadRegistry();
    saveRegistry({
      ...registry,
      providers: [...(registry.providers || []), {
        id: 'prov_imagineart',
        name: 'ImagineArt',
        kind: 'openai-compatible',
        apiKey: 'test-key',
        baseUrl: 'https://api.imagine.art',
        models: [{ modelId: 'imagineart-1.5-pro', name: 'ImagineArt 1.5 Pro', uses: ['image'] }],
      }],
    });
    const ratios15 = getAspectRatioOptions('prov_imagineart::img::imagineart-1.5-pro', '2K')
      .map(option => option.value);
    expect(ratios15).not.toContain('21:9');
    expect(ratios15).not.toContain('4:5');
    expect(ratios15).toContain('16:9');
  });

  it('parses OpenAI data arrays that contain bare strings', () => {
    expect(parseUpstreamModelList({ data: ['gpt-4o-mini', { id: 'grok-4.3' }] })).toEqual([
      'gpt-4o-mini',
      'grok-4.3',
    ]);
  });

  it('keeps existing uses when merging fetched ids and only guesses for new rows', () => {
    const merged = mergeFetchedModels(
      [{ modelId: 'gpt-4o-mini', name: 'Mini', uses: ['text', 'image'] }],
      ['gpt-4o-mini', 'grok-imagine-image'],
    );
    expect(merged[0]).toEqual({ modelId: 'gpt-4o-mini', name: 'Mini', uses: ['text', 'image'] });
    expect(merged[1]).toMatchObject({ modelId: 'grok-imagine-image', name: 'grok-imagine-image', uses: ['image'] });
    expect(merged[1].id).toBeTruthy();
  });

  it('migrates old text/image rows that share a key into one provider', () => {
    const imageModels: ImageModelConfig[] = [{
      id: 'img_old',
      protocol: 'openai',
      name: 'Banana',
      modelId: 'gemini-3-pro-image-preview',
      apiKey: 'test-key',
      baseUrl: 'https://example.test/v1',
      builtinPreset: 'antigravity-gemini-image',
      maxRefImages: 14,
      maxOutputSize: '4K',
      supportsAdvancedParams: false,
    }];
    const textModels: TextModelConfig[] = [{
      id: 'txt_old',
      protocol: 'openai-chat-completions',
      name: 'Chat',
      modelId: 'gpt-4o-mini',
      apiKey: 'test-key',
      baseUrl: 'https://example.test/v1',
    }];

    const providers = migrateLegacyProviders(imageModels, textModels);
    expect(providers).toHaveLength(1);
    expect(providers[0].apiKey).toBe('test-key');
    expect(providers[0].baseUrl).toBe('https://example.test/v1');
    expect(providers[0].models.map((entry) => entry.modelId).sort()).toEqual([
      'gemini-3-pro-image-preview',
      'gpt-4o-mini',
    ]);

    const derived = deriveImageAndTextModels(providers);
    expect(derived.imageModels[0].id).toBe('img_old');
    expect(derived.textModels[0].id).toBe('txt_old');
    expect(derived.imageModels[0].protocol).toBe('openai');
    expect(derived.textModels[0].protocol).toBe('openai-chat-completions');
  });

  it('loads legacy localStorage as providers and keeps derived lists', () => {
    localStorage.setItem('nova-model-registry', JSON.stringify({
      imageModels: [{
        id: 'img_old',
        protocol: 'openai',
        name: 'GPT Image',
        modelId: 'gpt-image-2',
        apiKey: 'test-key',
        baseUrl: 'https://example.test',
        builtinPreset: 'gpt-image-2',
        maxRefImages: 4,
        maxOutputSize: '1K',
        supportsAdvancedParams: true,
      }],
      textModels: [{
        id: 'txt_old',
        protocol: 'openai-chat-completions',
        name: 'Chat',
        modelId: 'gpt-4o-mini',
        apiKey: 'test-key',
        baseUrl: 'https://example.test',
      }],
      defaults: {},
    }));

    const registry = loadRegistry();
    expect(registry.providers).toHaveLength(1);
    expect(registry.imageModels[0].id).toBe('img_old');
    expect(registry.textModels[0].id).toBe('txt_old');
  });

  it('maps grok-imagine models on openai-compatible providers to grok protocol', () => {
    const derived = deriveImageAndTextModels([{
      id: 'prov_grok',
      name: 'Gateway',
      kind: 'openai-compatible',
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
      models: [{
        modelId: 'grok-imagine-image',
        name: 'Grok Imagine',
        uses: ['image'],
      }],
    }]);
    expect(derived.imageModels[0].protocol).toBe('grok');
    expect(derived.imageModels[0].builtinPreset).toBe('grok-imagine-image');
  });

  it('openai-compatible gemini image models keep the openai protocol', () => {
    const derived = deriveImageAndTextModels([{
      id: 'prov_1',
      name: 'Gateway',
      kind: 'openai-compatible',
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
      models: [{
        modelId: 'gemini-3-pro-image-preview',
        name: 'Gemini Image',
        uses: ['image'],
      }],
    }]);
    expect(derived.imageModels[0].protocol).toBe('openai');
    expect(derived.imageModels[0].builtinPreset).toBe('antigravity-gemini-image');
  });

  it('toggles uses and adds manual model ids', () => {
    const provider = addManualProviderModel({
      id: 'prov_1',
      name: 'Gateway',
      kind: 'openai-compatible',
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
      models: [],
    }, 'my-hidden-model');
    expect(provider.models[0]).toMatchObject({ modelId: 'my-hidden-model', manual: true, uses: ['text'] });
    const toggled = toggleProviderModelUse(provider, provider.models[0].id || 'my-hidden-model', 'image');
    expect(toggled.models[0].uses).toEqual(['text', 'image']);
  });

  it('keeps a second copy of the same model id so aliases can differ', () => {
    const first = addManualProviderModel({
      id: 'prov_1',
      name: 'Gateway',
      kind: 'openai-compatible',
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
      models: [],
    }, 'gpt-image-2');
    const renamed = {
      ...first,
      models: first.models.map((entry, index) => index === 0 ? { ...entry, name: 'GPT Image 稳' } : entry),
    };
    const second = addManualProviderModel(renamed, 'gpt-image-2');
    expect(second.models).toHaveLength(2);
    expect(second.models[0].name).toBe('GPT Image 稳');
    expect(second.models[1].name).toBe('gpt-image-2 (2)');
    expect(second.models[0].id).not.toBe(second.models[1].id);
  });

  it('keeps gpt-5 text models on Responses and claude gateways on Chat Completions', () => {
    expect(guessTextProtocol('openai-compatible', 'gpt-5.5')).toBe('openai-responses');
    expect(guessTextProtocol('openai-compatible', 'claude-sonnet-4-6')).toBe('openai-chat-completions');

    const migrated = migrateLegacyProviders([], [{
      id: 'txt_old',
      protocol: 'openai-responses',
      name: 'GPT 5.5',
      modelId: 'gpt-5.5',
      apiKey: 'test-key',
      baseUrl: 'https://example.test/v1',
    }]);
    const derived = deriveImageAndTextModels(migrated);
    expect(derived.textModels[0].protocol).toBe('openai-responses');
  });

  it('corrects gemini image presets stored as gpt-image-2 and gpt-image on google providers', () => {
    expect(resolveDerivedImagePreset('google', 'gemini-3.1-flash-image', 'gpt-image-2')).toBe('gemini-3.1-flash-image-preview');
    expect(resolveDerivedImageProtocol('google', 'gemini-3.1-flash-image', 'gemini-3.1-flash-image-preview')).toBe('google');
    expect(resolveDerivedImageProtocol('google', 'gpt-image-2-c', 'gpt-image-2')).toBe('openai');

    const derived = deriveImageAndTextModels([{
      id: 'prov_google',
      name: 'Google mix',
      kind: 'google',
      apiKey: 'test-key',
      baseUrl: 'https://example.test',
      models: [
        { modelId: 'gemini-3.1-flash-image', name: 'Gemini', uses: ['image'], builtinPreset: 'gpt-image-2' },
        { modelId: 'gpt-image-2-c', name: 'GPT Image 稳', uses: ['image'], builtinPreset: 'gpt-image-2' },
      ],
    }]);
    expect(derived.imageModels[0]).toMatchObject({
      modelId: 'gemini-3.1-flash-image',
      protocol: 'google',
      builtinPreset: 'gemini-3.1-flash-image-preview',
    });
    expect(derived.imageModels[1]).toMatchObject({
      modelId: 'gpt-image-2-c',
      protocol: 'openai',
      builtinPreset: 'gpt-image-2',
    });
  });

  it('disambiguates duplicate display names with the provider name', () => {
    const derived = deriveImageAndTextModels([
      {
        id: 'prov_a',
        name: 'gpt',
        kind: 'openai-compatible',
        apiKey: 'test-key',
        baseUrl: 'https://example.test/v1',
        models: [{ modelId: 'gpt-image-2', name: 'gpt-image-2', uses: ['image'] }],
      },
      {
        id: 'prov_b',
        name: 'gulie',
        kind: 'openai-compatible',
        apiKey: 'other-key',
        baseUrl: 'https://other.example/v1',
        models: [{ modelId: 'gpt-image-2', name: 'gpt-image-2', uses: ['image'] }],
      },
    ]);
    expect(derived.imageModels.map((model) => model.name).sort()).toEqual([
      'gpt-image-2（gpt）',
      'gpt-image-2（gulie）',
    ]);
  });

  it('does not persist private gateway hostnames from tests', () => {
    saveRegistry({
      providers: [{
        id: 'prov_1',
        name: 'Example',
        kind: 'openai-compatible',
        apiKey: 'test-key',
        baseUrl: 'https://example.test',
        models: [{ modelId: 'gpt-4o-mini', name: 'Mini', uses: ['text'] }],
      }],
      imageModels: [],
      textModels: [],
      defaults: {
        textToImage: '',
        imageToImage: '',
        reversePrompt: '',
        agent: '',
        promptOptimize: '',
        layoutSpec: '',
        imageDescribe: '',
        sliceDecomposition: '',
        sliceReconstruct: '',
        sliceImageEdit: '',
      },
    });
    expect(localStorage.getItem('nova-model-registry') || '').not.toMatch(/alibb123|ccwu\.cc/);
  });

  it('builds a prefilled provider draft from a plugin package and applies modelRules on fetch/manual add', () => {
    const ccodeLikePlugin: InstalledPlugin = {
      id: 'ccode',
      name: 'Ccode API',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['text', 'image', 'video'],
      description: '站点自营，高性价比中转站',
      author: 'Ccode',
      homepage: 'https://api.ccode.vip',
      outputs: ['text', 'image', 'video'],
      credential: {
        source: 'client',
        label: '视频 API Key',
        defaultBaseUrl: 'https://api.ccode.vip',
      },
      permissions: { hosts: ['api.ccode.vip'] },
      provider: {
        defaultKind: 'openai-compatible',
        listProtocol: 'openai',
        presetModels: [
          { modelId: 'gpt-6.2-astra-c', name: 'GPT-6.2 Astra', uses: ['text'], textProtocol: 'openai-responses' },
          { modelId: 'gemini-nano-banana-2.1', name: 'Nano Banana 2.1', uses: ['image'], imageProtocol: 'google', maxRefImages: 14, maxOutputSize: '4K' },
          { modelId: 'grok-imagine-image-2.0', name: 'Grok 2.0', uses: ['image'], imageProtocol: 'grok', maxRefImages: 5, maxOutputSize: '2K' },
        ],
        modelRules: [
          { match: '^(seedance-|minimax-h3-)', uses: ['video'] },
          { match: '^grok-imagine-image-2\\.0', uses: ['image'], imageProtocol: 'grok', maxRefImages: 5 },
          { match: '(gemini-.*image|nano-banana)', uses: ['image'], imageProtocol: 'google', maxRefImages: 14 },
          { match: '^gemini-', uses: ['text'], textProtocol: 'google-gemini' },
        ],
      },
      media: {},
      models: [],
      uiSchema: null,
    };

    const draft = createProviderDraftFromPlugin(ccodeLikePlugin);
    expect(draft.pluginId).toBe('ccode');
    expect(draft.name).toBe('Ccode API');
    expect(draft.baseUrl).toBe('https://api.ccode.vip');
    expect(draft.models.map((m) => m.modelId)).toEqual([
      'gpt-6.2-astra-c',
      'gemini-nano-banana-2.1',
      'grok-imagine-image-2.0',
    ]);

    const fetched = mergeFetchedModels(
      draft.models,
      ['seedance-2.5-pro-720p', 'gemini-3.8-flash-i', 'gemini-3-pro-image-preview'],
      ccodeLikePlugin.provider?.modelRules,
    );
    expect(fetched.find((m) => m.modelId === 'seedance-2.5-pro-720p')?.uses).toEqual(['video']);
    expect(fetched.find((m) => m.modelId === 'gemini-3.8-flash-i')?.textProtocol).toBe('google-gemini');
    expect(fetched.find((m) => m.modelId === 'gemini-3-pro-image-preview')?.imageProtocol).toBe('google');

    const manuallyAdded = addManualProviderModel(
      { ...draft, apiKey: 'sk-ccode' },
      'grok-imagine-image-2.0',
      ccodeLikePlugin.provider?.modelRules,
    );
    expect(manuallyAdded.models[manuallyAdded.models.length - 1]).toMatchObject({
      modelId: 'grok-imagine-image-2.0',
      imageProtocol: 'grok',
      maxRefImages: 5,
      manual: true,
    });

    const derived = deriveImageAndTextModels([{ ...draft, models: fetched, apiKey: 'sk-ccode' }]);
    // video 条目不会进入 textModels 或 imageModels
    expect(derived.textModels.map((m) => m.modelId)).toEqual(['gpt-6.2-astra-c', 'gemini-3.8-flash-i']);
    const banana = derived.imageModels.find((m) => m.modelId === 'gemini-nano-banana-2.1');
    const grok2 = derived.imageModels.find((m) => m.modelId === 'grok-imagine-image-2.0');
    expect(banana).toMatchObject({ protocol: 'google', maxRefImages: 14, maxOutputSize: '4K' });
    expect(grok2).toMatchObject({ protocol: 'grok', maxRefImages: 5, maxOutputSize: '2K' });
    expect(guessModelUses('seedance-2.5-pro-720p')).toEqual(['video']);
    expect(guessModelUses('minimax-h3-original-768p')).toEqual(['video']);
  });

  it('extracts prefixes and sorts fetched sync plan into removed, added, synced categories', () => {
    expect(extractModelPrefix('openai/gpt-5.4')).toBe('openai');
    expect(extractModelPrefix('gpt-image-2.6')).toBe('gpt');
    expect(extractModelPrefix('codex-auto-review')).toBe('codex');
    expect(['qwen/qwen3.8-max', 'anthropic/claude-opus-5', 'deepseek/deepseek-v4', 'gpt-4o'].sort(compareModelsByPrefix)).toEqual([
      'anthropic/claude-opus-5',
      'deepseek/deepseek-v4',
      'gpt-4o',
      'qwen/qwen3.8-max',
    ]);

    const existing = [
      { id: 'row_synced_qwen', modelId: 'qwen/qwen3.8-max', name: '千问主力', uses: ['text' as const] },
      { id: 'row_removed_1', modelId: 'zzz-legacy', name: '旧模型', uses: ['text' as const] },
      { id: 'row_removed_2', modelId: 'alpha-deprecated', name: 'Alpha Old', uses: ['text' as const] },
      { id: 'row_synced_auto', modelId: 'orcarouter/free', name: '免费路由', uses: ['text' as const] },
    ];
    const fetchedIds = [
      'qwen/qwen3.8-max',
      'orcarouter/free',
      'openai/gpt-5.4',
      'deepseek/deepseek-v4.1-flash-free',
      'openai/text-embedding-3-small',
      'anthropic/claude-sonnet-5.5',
    ];
    const rules = [
      { match: 'text-embedding', ignore: true },
      { match: '^openai/gpt-5', uses: ['text' as const], textProtocol: 'openai-responses' as const },
    ];

    const plan = buildFetchedModelSyncPlan(existing, fetchedIds, rules);
    expect(plan.removed.map((item) => item.entry.modelId)).toEqual([
      'alpha-deprecated',
      'zzz-legacy',
    ]);
    expect(plan.added.map((item) => item.entry.modelId)).toEqual([
      'anthropic/claude-sonnet-5.5',
      'deepseek/deepseek-v4.1-flash-free',
      'openai/gpt-5.4',
    ]);
    expect(plan.added.find((item) => item.entry.modelId === 'openai/gpt-5.4')?.entry.textProtocol).toBe('openai-responses');
    expect(plan.synced.map((item) => item.entry.modelId)).toEqual([
      'orcarouter/free',
      'qwen/qwen3.8-max',
    ]);

    const next = applyFetchedModelSelection(
      existing,
      ['deepseek/deepseek-v4.1-flash-free', 'openai/gpt-5.4'],
      ['row_removed_2'],
      rules,
    );
    expect(next.map((m) => m.modelId)).toEqual([
      'qwen/qwen3.8-max',
      'zzz-legacy',
      'orcarouter/free',
      'deepseek/deepseek-v4.1-flash-free',
      'openai/gpt-5.4',
    ]);
    expect(next.find((m) => m.modelId === 'qwen/qwen3.8-max')?.name).toBe('千问主力');
    expect(next.find((m) => m.modelId === 'openai/gpt-5.4')?.textProtocol).toBe('openai-responses');
  });

  it('preserves omitResponseFormat across provider derivation and registry persistence', () => {
    saveRegistry({
      providers: [{
        id: 'prov_gpt',
        name: 'OpenAI',
        kind: 'openai-compatible',
        apiKey: 'test-key',
        baseUrl: 'https://api.openai.com/v1',
        models: [
          {
            id: 'row_1',
            modelId: 'gpt-image-1',
            name: 'GPT Image 1',
            uses: ['image'],
            omitResponseFormat: true,
          },
          {
            id: 'row_2',
            modelId: 'gpt-image-2',
            name: 'GPT Image 2',
            uses: ['image'],
          },
        ],
      }],
      imageModels: [],
      textModels: [],
      defaults: {
        textToImage: '',
        imageToImage: '',
        reversePrompt: '',
        agent: '',
        promptOptimize: '',
        layoutSpec: '',
        imageDescribe: '',
        sliceDecomposition: '',
        sliceReconstruct: '',
        sliceImageEdit: '',
      },
    });

    const loaded = loadRegistry();
    expect(loaded.providers?.[0].models[0].omitResponseFormat).toBe(true);
    expect(loaded.providers?.[0].models[1].omitResponseFormat).toBeUndefined();
    expect(loaded.imageModels.find((m) => m.modelId === 'gpt-image-1')?.omitResponseFormat).toBe(true);
    expect(loaded.imageModels.find((m) => m.modelId === 'gpt-image-2')?.omitResponseFormat).toBeUndefined();
  });
});

