const assert = require('node:assert/strict');
const test = require('node:test');

const { resolveTemplate } = require('../plugin-runtime/template');
const { classifyStatus, extractProgress, normalizeResult, pickFirstString } = require('../plugin-runtime/extract');
const { validatePluginPackage } = require('../plugin-runtime/validate');
const { validateAndNormalizeInput, resolveModelFromFacets, InputError } = require('../plugin-runtime/input');
const { buildContext, assertUrlAllowed, isLocallyScopedHost } = require('../plugin-runtime/executor');
const { verifyPlugin } = require('../plugin-runtime/verify');
const registry = require('../plugin-runtime/registry');

const H3 = 'sample-h3';

const SAMPLE_DECLARATIVE_MANIFEST = {
  apiVersion: 1,
  id: H3,
  name: 'MiniMax H3（声明式示例）',
  version: '1.0.0',
  kind: 'video',
  description: '声明式模板测试夹具',
  credential: {
    source: 'client',
    label: 'API Key',
    defaultBaseUrl: 'https://pro.ccode.vip',
  },
  permissions: {
    hosts: ['pro.ccode.vip'],
  },
  media: {
    images: { maxCount: 9 },
    videos: { maxCount: 3 },
    audios: { maxCount: 3 },
  },
  models: [
    { id: 'minimax-h3-original-768p', name: 'H3 原版 768P', shortName: 'H3 768P', price: { unit: 'per-second', amount: 0.15, currency: 'CNY' } },
    { id: 'minimax-h3-original-1080p', name: 'H3 原版 1080P', shortName: 'H3 1080P', price: { unit: 'per-second', amount: 0.2, currency: 'CNY' } },
    { id: 'minimax-h3-original-cf-2k', name: 'H3 原版 2K', shortName: 'H3 2K', price: { unit: 'per-second', amount: 0.23, currency: 'CNY' } },
    { id: 'minimax-h3-original-cf-4k', name: 'H3 原版 4K', shortName: 'H3 4K', price: { unit: 'per-second', amount: 0.29, currency: 'CNY' } },
    { id: 'minimax-h3-comic-768p', name: 'H3 漫画 768P', shortName: 'H3 漫画 768P', price: { unit: 'per-second', amount: 0.19, currency: 'CNY' } },
    { id: 'minimax-h3-comic-cf-2k', name: 'H3 漫画 2K', shortName: 'H3 漫画 2K', price: { unit: 'per-second', amount: 0.27, currency: 'CNY' } },
    { id: 'minimax-h3-comic-cf-4k', name: 'H3 漫画 4K', shortName: 'H3 漫画 4K', price: { unit: 'per-second', amount: 0.33, currency: 'CNY' } },
    { id: 'minimax-h3-quantized-768p', name: 'H3 量化 768P', shortName: 'H3 量化 768P', price: { unit: 'per-second', amount: 0.08, currency: 'CNY' } },
  ],
};

const SAMPLE_DECLARATIVE_UI_SCHEMA = {
  apiVersion: 1,
  priceQuantityField: 'seconds',
  layout: {
    toolbar: ['$model', 'mode', '$resolution', 'aspectRatio', 'seconds'],
    body: ['firstFrame', 'lastFrame', 'multiImage', 'multiVideo', 'multiAudio', 'prompt'],
  },
  modelSelector: {
    label: '模型与档位',
    familyLabel: 'MiniMax H3',
    facets: [
      { key: 'tier', label: '档位', control: 'list' },
      { key: 'resolution', label: '分辨率', control: 'list', hideWhenSingle: true },
    ],
    facetOptions: {
      tier: [
        { value: 'standard', label: 'Standard', fullLabel: '原版' },
        { value: 'comic', label: 'Comic', fullLabel: '漫画版' },
        { value: 'lite', label: 'Lite', fullLabel: '量化版' },
      ],
      resolution: [
        { value: '768P', label: '768P' },
        { value: '1080P', label: '1080P' },
        { value: '2K', label: '2K' },
        { value: '4K', label: '4K' },
      ],
    },
    variants: [
      { model: 'minimax-h3-original-768p', tier: 'standard', resolution: '768P' },
      { model: 'minimax-h3-original-1080p', tier: 'standard', resolution: '1080P' },
      { model: 'minimax-h3-original-cf-2k', tier: 'standard', resolution: '2K' },
      { model: 'minimax-h3-original-cf-4k', tier: 'standard', resolution: '4K' },
      { model: 'minimax-h3-comic-768p', tier: 'comic', resolution: '768P' },
      { model: 'minimax-h3-comic-cf-2k', tier: 'comic', resolution: '2K' },
      { model: 'minimax-h3-comic-cf-4k', tier: 'comic', resolution: '4K' },
      { model: 'minimax-h3-quantized-768p', tier: 'lite', resolution: '768P' },
    ],
  },
  fields: [
    {
      key: 'mode',
      type: 'select',
      label: '生成模式',
      default: 'multi-reference',
      options: [
        { value: 'multi-reference', label: '全能参考' },
        { value: 'first-last-frame', label: '首尾帧', availableWhen: { tier: ['standard', 'comic'] } },
      ],
    },
    {
      key: 'aspectRatio',
      type: 'select-grid',
      label: '画面比例',
      default: '9:16',
      options: ['16:9', '9:16', '1:1', '2:3', '3:2', '3:4', '4:3', '21:9'].map(v => ({ value: v, label: v })),
    },
    {
      key: 'seconds',
      type: 'select-grid',
      label: '视频时长',
      default: 4,
      options: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(v => ({ value: v, label: String(v) })),
    },
    {
      key: 'firstFrame',
      type: 'media',
      kind: 'images',
      style: 'frame',
      label: '首帧',
      required: true,
      showIf: { mode: ['first-last-frame'] },
      maxCount: { byFacet: 'tier', values: { standard: 1, comic: 1 }, default: 0 },
    },
    {
      key: 'lastFrame',
      type: 'media',
      kind: 'images',
      style: 'frame',
      label: '尾帧',
      showIf: { mode: ['first-last-frame'] },
      maxCount: { byFacet: 'tier', values: { standard: 1, comic: 1 }, default: 0 },
    },
    {
      key: 'multiImage',
      type: 'media',
      kind: 'images',
      style: 'thumbnail',
      label: '参考图片',
      requiredIf: { resolution: ['2K', '4K'] },
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { standard: 9, comic: 9, lite: 4 }, default: 0 },
    },
    {
      key: 'multiVideo',
      type: 'media',
      kind: 'videos',
      style: 'chip',
      label: '参考视频',
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { standard: 3, comic: 3 }, default: 0 },
    },
    {
      key: 'multiAudio',
      type: 'media',
      kind: 'audios',
      style: 'chip',
      label: '参考音频',
      showIf: { mode: ['multi-reference'] },
      maxCount: { byFacet: 'tier', values: { standard: 3, comic: 3 }, default: 0 },
    },
    {
      key: 'prompt',
      type: 'textarea',
      label: '提示词描述',
      required: true,
      maxLength: 5000,
    },
  ],
};

const SAMPLE_DECLARATIVE_PROVIDER = {
  apiVersion: 1,
  submit: {
    method: 'POST',
    url: '{{baseUrl}}/v1/videos',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer {{apiKey}}' },
    body: {
      model: '{{model}}',
      prompt: '{{fields.prompt}}',
      seconds: '{{string fields.seconds}}',
      aspect_ratio: '{{fields.aspectRatio}}',
      size: { $switch: '{{facet.resolution}}', $cases: { '2K': '2K', '4K': '4K' } },
      workflow_id: { $switch: '{{fields.mode}}', $cases: { 'first-last-frame': 'fl2v' } },
      images: {
        $switch: '{{fields.mode}}',
        $cases: {
          'first-last-frame': '{{concat media.firstFrame media.lastFrame}}',
          'multi-reference': '{{media.multiImage}}',
        },
      },
      reference_videos: '{{media.multiVideo}}',
      reference_audios: '{{media.multiAudio}}',
    },
    extract: { taskId: ['id', 'task_id', 'data.id'] },
    error: { from: ['error.message', 'error', 'message'] },
  },
  poll: {
    method: 'GET',
    url: '{{baseUrl}}/v1/videos/{{upstreamTaskId}}',
    headers: { Authorization: 'Bearer {{apiKey}}' },
    status: {
      from: ['status', 'state'],
      completed: ['completed', 'success', 'succeeded', 'done'],
      failed: ['failed', 'fail', 'error'],
      queued: ['queued', 'pending'],
      processing: ['processing', 'running'],
    },
    progress: { from: ['progress'], scale: '0-100' },
    result: {
      assets: [
        {
          kind: 'video',
          mime: 'video/mp4',
          url: ['video_url', 'url'],
          durationSec: ['duration', 'seconds'],
          fallbackUrl: '{{baseUrl}}/v1/videos/{{upstreamTaskId}}/content',
        },
      ],
    },
    error: { from: ['error.message', 'error', 'message'] },
  },
};

let _cachedSamplePlugin = null;

function h3Plugin() {
  if (!_cachedSamplePlugin) {
    const check = validatePluginPackage({
      manifest: SAMPLE_DECLARATIVE_MANIFEST,
      uiSchema: SAMPLE_DECLARATIVE_UI_SCHEMA,
      provider: SAMPLE_DECLARATIVE_PROVIDER,
      dirName: H3,
    });
    assert.equal(check.ok, true, check.message);
    _cachedSamplePlugin = {
      id: SAMPLE_DECLARATIVE_MANIFEST.id,
      manifest: SAMPLE_DECLARATIVE_MANIFEST,
      capabilities: check.capabilities,
      capabilitySet: new Set(check.capabilities),
      uiSchema: check.uiSchema,
      provider: SAMPLE_DECLARATIVE_PROVIDER,
      allowedHosts: new Set(SAMPLE_DECLARATIVE_MANIFEST.permissions.hosts.map(h => h.toLowerCase())),
    };
  }
  return _cachedSamplePlugin;
}

// ===== 模板求值 =====

test('整串单表达式保留原始类型', () => {
  const ctx = { fields: { seconds: 8, list: ['a', 'b'] } };
  assert.equal(resolveTemplate('{{fields.seconds}}', ctx), 8);
  assert.deepEqual(resolveTemplate('{{fields.list}}', ctx), ['a', 'b']);
  assert.equal(resolveTemplate('{{string fields.seconds}}', ctx), '8');
});

test('插值到字符串中间时空值渲染为空串', () => {
  const ctx = { baseUrl: 'https://x.test', upstreamTaskId: 'abc' };
  assert.equal(resolveTemplate('{{baseUrl}}/v1/videos/{{upstreamTaskId}}', ctx), 'https://x.test/v1/videos/abc');
  assert.equal(resolveTemplate('{{baseUrl}}/v1/videos/{{missing}}', ctx), 'https://x.test/v1/videos/');
});

test('对象字段的空值被丢弃，$keep 可保留', () => {
  const resolved = resolveTemplate(
    { a: '{{missing}}', b: '{{list}}', c: '{{zero}}', d: { $keep: '{{missing}}' } },
    { list: [], zero: 0 },
  );
  assert.deepEqual(resolved, { c: 0, d: null });
});

test('$switch 命中 / 未命中 / 默认值', () => {
  const spec = { $switch: '{{facet.resolution}}', $cases: { '2K': '2K', '4K': '4K' } };
  assert.equal(resolveTemplate(spec, { facet: { resolution: '2K' } }), '2K');
  assert.equal(resolveTemplate(spec, { facet: { resolution: '768P' } }), undefined);
  assert.equal(
    resolveTemplate({ ...spec, $default: 'auto' }, { facet: { resolution: '768P' } }),
    'auto',
  );
});

test('concat 展平数组并丢空项，join 拼接', () => {
  const ctx = { media: { firstFrame: ['a'], lastFrame: [], multiImage: ['b', 'c'] } };
  assert.deepEqual(resolveTemplate('{{concat media.firstFrame media.lastFrame}}', ctx), ['a']);
  assert.deepEqual(resolveTemplate('{{concat media.firstFrame media.multiImage}}', ctx), ['a', 'b', 'c']);
  assert.equal(resolveTemplate("{{join ',' media.multiImage}}", ctx), 'b,c');
});

test('未知函数报错而不是静默当成路径', () => {
  assert.throws(() => resolveTemplate('{{nope a b}}', {}), /未知的模板函数/);
});

// ===== 上游响应取值 =====

test('状态词表归一化，未识别时按 processing 处理', () => {
  const spec = {
    completed: ['completed', 'success'],
    failed: ['failed'],
    queued: ['queued'],
    processing: ['processing'],
  };
  assert.equal(classifyStatus({ status: 'Success' }, spec, 't').state, 'completed');
  assert.equal(classifyStatus({ state: 'queued' }, spec, 't').state, 'queued');
  const unknown = classifyStatus({ status: 'wat' }, spec, 't');
  assert.equal(unknown.state, 'processing');
  assert.equal(unknown.recognized, false);
});

test('进度不做量纲猜测', () => {
  assert.equal(extractProgress({ progress: 42 }, { from: ['progress'] }), 42);
  assert.equal(extractProgress({ progress: '42' }, { from: ['progress'] }), 42);
  assert.equal(extractProgress({ progress: 0.5 }, { from: ['progress'], scale: '0-1' }), 50);
  assert.equal(extractProgress({}, { from: ['progress'] }), undefined);
  assert.equal(extractProgress({ progress: 'n/a' }, { from: ['progress'] }), undefined);
});

test('候选路径按顺序取第一个非空值', () => {
  assert.equal(pickFirstString({ b: 'second' }, ['a', 'b']), 'second');
  assert.equal(pickFirstString({ data: [{ url: 'deep' }] }, ['x', 'data.0.url']), 'deep');
  assert.equal(pickFirstString({ a: {} }, ['a']), undefined);
});

test('产物归一化：URL 改写与 fallback', () => {
  const spec = {
    assets: [{
      kind: 'video',
      url: ['video_url'],
      fallbackUrl: 'https://cdn.test/v1/videos/{{upstreamTaskId}}/content',
    }],
    rewriteHosts: { 'origin.internal.test': 'cdn.test' },
  };
  const ctx = { upstreamTaskId: 'task-1' };

  const rewritten = normalizeResult(
    { video_url: 'https://origin.internal.test/a.mp4' }, spec, ctx, resolveTemplate);
  assert.equal(rewritten.assets[0].url, 'https://cdn.test/a.mp4');

  const untouched = normalizeResult(
    { video_url: 'https://other.test/a.mp4' }, spec, ctx, resolveTemplate);
  assert.equal(untouched.assets[0].url, 'https://other.test/a.mp4');

  const fallback = normalizeResult({}, spec, ctx, resolveTemplate);
  assert.equal(fallback.assets[0].url, 'https://cdn.test/v1/videos/task-1/content');
});

test('没有 rewriteHosts 时产物地址原样保留', () => {
  // 未配置域名改写时产物应沿用上游返回的原生地址
  const plugin = h3Plugin();
  assert.equal(plugin.provider.poll.result.rewriteHosts, undefined);
  const normalized = normalizeResult(
    { video_url: 'https://out.upstream.test/a.mp4' },
    plugin.provider.poll.result,
    { upstreamTaskId: 'x', baseUrl: 'https://pro.ccode.vip' },
    resolveTemplate,
  );
  assert.equal(normalized.assets[0].url, 'https://out.upstream.test/a.mp4');
});

// ===== 校验器 =====

test('校验器指出具体是哪个字段写错了', () => {
  const result = validatePluginPackage({
    manifest: { apiVersion: 1, id: 'Bad_Id', name: '', version: 'x', kind: 'audio' },
    uiSchema: { apiVersion: 2 },
    provider: {},
    dirName: 'bad-id',
  });
  assert.equal(result.ok, false);
  assert.match(result.message, /manifest\.id/);
  assert.match(result.message, /manifest\.version/);
  assert.match(result.message, /manifest\.kind/);
  assert.match(result.message, /ui\.schema\.apiVersion/);
  assert.match(result.message, /provider\.submit/);
});

test('manifest.id 必须与目录名一致', () => {
  const plugin = h3Plugin();
  const result = validatePluginPackage({
    manifest: plugin.manifest,
    uiSchema: plugin.uiSchema,
    provider: plugin.provider,
    dirName: 'other-dir',
  });
  assert.equal(result.ok, false);
  assert.match(result.message, /必须与插件目录名/);
});

test('variants 引用未申报的模型会被拦下', () => {
  const plugin = h3Plugin();
  const uiSchema = JSON.parse(JSON.stringify(plugin.uiSchema));
  uiSchema.modelSelector.variants[0].model = 'not-declared';
  const result = validatePluginPackage({
    manifest: plugin.manifest, uiSchema, provider: plugin.provider, dirName: H3,
  });
  assert.equal(result.ok, false);
  assert.match(result.message, /未在 manifest\.models 中申报/);
});

// ===== 注册表 + 声明式插件校验 =====

test('声明式视频插件通过全部校验并能识别允许主机', () => {
  const plugin = h3Plugin();
  assert.equal(plugin.manifest.models.length, 8);
  assert.equal(plugin.uiSchema.modelSelector.variants.length, 8);
  assert.ok(plugin.allowedHosts.has('pro.ccode.vip'));
});

test('下发给前端的描述不含 provider 模板', () => {
  const described = registry.describeForClient(h3Plugin());
  assert.equal(described.provider, undefined);
  assert.equal(described.models.length, 8);
  assert.equal(described.models[0].price.unit, 'per-second');
  assert.ok(described.uiSchema.modelSelector);
});

// ===== facet 反解模型 =====

test('facet 组合反解模型 ID', () => {
  const { uiSchema } = h3Plugin();
  assert.equal(resolveModelFromFacets(uiSchema, { tier: 'standard', resolution: '1080P' }), 'minimax-h3-original-1080p');
  assert.equal(resolveModelFromFacets(uiSchema, { tier: 'lite', resolution: '768P' }), 'minimax-h3-quantized-768p');
  // 漫画版没有 1080P
  assert.equal(resolveModelFromFacets(uiSchema, { tier: 'comic', resolution: '1080P' }), null);
});

// ===== 入参校验 =====

const MEDIA = kind => `https://host.test/api/nova/plugin-media/${kind}.png`;

function baseInput(overrides = {}) {
  return {
    facets: { tier: 'standard', resolution: '768P' },
    fields: { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: '一只猫' },
    media: {},
    ...overrides,
  };
}

test('合规入参归一化后只保留可见字段', () => {
  const result = validateAndNormalizeInput(h3Plugin(), baseInput());
  assert.equal(result.model, 'minimax-h3-original-768p');
  assert.deepEqual(result.fields, { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: '一只猫' });
  assert.deepEqual(result.media, {});
});

test('不可见字段的残留值被丢弃', () => {
  const result = validateAndNormalizeInput(h3Plugin(), baseInput({
    // 全能参考模式下首尾帧不可见，切档位残留的素材不应被提交
    media: { firstFrame: [MEDIA('a')] },
  }));
  assert.equal(result.media.firstFrame, undefined);
});

test('2K / 4K 必须带参考图', () => {
  const plugin = h3Plugin();
  assert.throws(
    () => validateAndNormalizeInput(plugin, baseInput({ facets: { tier: 'standard', resolution: '2K' } })),
    /参考图片.*必填/,
  );
  const ok = validateAndNormalizeInput(plugin, baseInput({
    facets: { tier: 'standard', resolution: '2K' },
    media: { multiImage: [MEDIA('a')] },
  }));
  assert.equal(ok.model, 'minimax-h3-original-cf-2k');
});

test('首尾帧模式必须有首帧，尾帧可选', () => {
  const plugin = h3Plugin();
  const fl2v = overrides => baseInput({
    fields: { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 8, prompt: 'p' },
    ...overrides,
  });
  assert.throws(() => validateAndNormalizeInput(plugin, fl2v()), /首帧.*必填/);
  const ok = validateAndNormalizeInput(plugin, fl2v({ media: { firstFrame: [MEDIA('a')] } }));
  assert.deepEqual(ok.media, { firstFrame: [MEDIA('a')] });
});

test('量化版不支持首尾帧，也不支持视频/音频参考', () => {
  const plugin = h3Plugin();
  assert.throws(
    () => validateAndNormalizeInput(plugin, baseInput({
      facets: { tier: 'lite', resolution: '768P' },
      fields: { mode: 'first-last-frame', aspectRatio: '9:16', seconds: 8, prompt: 'p' },
    })),
    /不支持/,
  );
  assert.throws(
    () => validateAndNormalizeInput(plugin, baseInput({
      facets: { tier: 'lite', resolution: '768P' },
      media: { multiVideo: [MEDIA('v')] },
    })),
    /参考视频.*最多 0 个/,
  );
});

test('量化版参考图上限收紧到 4 张', () => {
  const plugin = h3Plugin();
  const five = Array.from({ length: 5 }, (_, i) => MEDIA(`i${i}`));
  assert.throws(
    () => validateAndNormalizeInput(plugin, baseInput({
      facets: { tier: 'lite', resolution: '768P' },
      media: { multiImage: five },
    })),
    /最多 4 个/,
  );
});

test('不存在的 facet 组合被拒绝', () => {
  assert.throws(
    () => validateAndNormalizeInput(h3Plugin(), baseInput({ facets: { tier: 'comic', resolution: '1080P' } })),
    /没有对应的模型/,
  );
});

test('前端声明的 model 与 facet 组合不一致时拒绝', () => {
  assert.throws(
    () => validateAndNormalizeInput(h3Plugin(), baseInput({ model: 'minimax-h3-quantized-768p' })),
    /模型与参数组合不匹配/,
  );
});

test('提示词为空、超长、以及非法枚举值都被拦下', () => {
  const plugin = h3Plugin();
  assert.throws(() => validateAndNormalizeInput(plugin, baseInput({
    fields: { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: '   ' },
  })), /不能为空/);
  assert.throws(() => validateAndNormalizeInput(plugin, baseInput({
    fields: { mode: 'multi-reference', aspectRatio: '9:16', seconds: 8, prompt: 'x'.repeat(5001) },
  })), /5000 字上限/);
  assert.throws(() => validateAndNormalizeInput(plugin, baseInput({
    fields: { mode: 'multi-reference', aspectRatio: '32:9', seconds: 8, prompt: 'p' },
  })), /画面比例.*无效/);
  assert.throws(() => validateAndNormalizeInput(plugin, baseInput({
    fields: { mode: 'multi-reference', aspectRatio: '9:16', seconds: 99, prompt: 'p' },
  })), /视频时长.*无效/);
});

test('外部素材地址不被接受', () => {
  assert.throws(
    () => validateAndNormalizeInput(h3Plugin(), baseInput({
      media: { multiImage: ['https://evil.test/a.png'] },
    })),
    /无效的素材地址/,
  );
});

test('InputError 是可识别的错误类型', () => {
  try {
    validateAndNormalizeInput(h3Plugin(), baseInput({ facets: {} }));
    assert.fail('应当抛错');
  } catch (error) {
    assert.ok(error instanceof InputError);
  }
});

// ===== 端到端：入参 → 上游请求体 =====
//
// 这几条是协议表达力的验收标准：商业分支里 createVideoTaskBackend 手写的每一条
// H3 特例（seconds 必须是字符串、size 与 aspect_ratio 互斥、fl2v 拼首尾帧、
// 可选素材字段有就传），都必须能纯靠 provider.json 表达出来。

function buildSubmitBody(input) {
  const plugin = h3Plugin();
  const normalized = validateAndNormalizeInput(plugin, input);
  const context = buildContext({
    plugin,
    baseUrl: 'https://pro.ccode.vip',
    apiKey: 'sk-test',
    model: normalized.model,
    facets: normalized.facets,
    fields: normalized.fields,
    media: normalized.media,
  });
  return resolveTemplate(plugin.provider.submit.body, context);
}

test('普通档位只传 aspect_ratio，不传 size', () => {
  const body = buildSubmitBody(baseInput());
  assert.deepEqual(body, {
    model: 'minimax-h3-original-768p',
    prompt: '一只猫',
    // 上游 Go 服务要求 seconds 是字符串，传数字会报 cannot unmarshal number
    seconds: '8',
    aspect_ratio: '9:16',
  });
  assert.equal('size' in body, false);
  assert.equal('workflow_id' in body, false);
});

test('CF 超分档位同时传 size 与 aspect_ratio', () => {
  const body = buildSubmitBody(baseInput({
    facets: { tier: 'standard', resolution: '4K' },
    media: { multiImage: [MEDIA('a')] },
  }));
  assert.equal(body.model, 'minimax-h3-original-cf-4k');
  assert.equal(body.size, '4K');
  assert.equal(body.aspect_ratio, '9:16');
  assert.deepEqual(body.images, [MEDIA('a')]);
});

test('首尾帧模式带 workflow_id，images 为首帧 + 尾帧', () => {
  const body = buildSubmitBody(baseInput({
    fields: { mode: 'first-last-frame', aspectRatio: '16:9', seconds: 6, prompt: 'p' },
    media: { firstFrame: [MEDIA('first')], lastFrame: [MEDIA('last')] },
  }));
  assert.equal(body.workflow_id, 'fl2v');
  assert.deepEqual(body.images, [MEDIA('first'), MEDIA('last')]);
  assert.equal('size' in body, false);
});

test('尾帧缺省时 images 只有首帧，不补空值', () => {
  const body = buildSubmitBody(baseInput({
    fields: { mode: 'first-last-frame', aspectRatio: '16:9', seconds: 6, prompt: 'p' },
    media: { firstFrame: [MEDIA('first')] },
  }));
  assert.deepEqual(body.images, [MEDIA('first')]);
});

test('参考视频 / 音频有就传，没有就整个字段不出现', () => {
  const withMedia = buildSubmitBody(baseInput({
    media: { multiImage: [MEDIA('i')], multiVideo: [MEDIA('v')], multiAudio: [MEDIA('a')] },
  }));
  assert.deepEqual(withMedia.reference_videos, [MEDIA('v')]);
  assert.deepEqual(withMedia.reference_audios, [MEDIA('a')]);

  const without = buildSubmitBody(baseInput());
  assert.equal('reference_videos' in without, false);
  assert.equal('reference_audios' in without, false);
  assert.equal('images' in without, false);
});

test('查询地址与鉴权头由模板拼出', () => {
  const plugin = h3Plugin();
  const context = buildContext({
    plugin, baseUrl: 'https://pro.ccode.vip', apiKey: 'sk-test', upstreamTaskId: 'up-42',
  });
  assert.equal(
    resolveTemplate(plugin.provider.poll.url, context),
    'https://pro.ccode.vip/v1/videos/up-42',
  );
  assert.deepEqual(
    resolveTemplate(plugin.provider.poll.headers, context),
    { Authorization: 'Bearer sk-test' },
  );
});

// ===== 出网闸门 =====

test('未申报的主机被拒绝出网', () => {
  const plugin = h3Plugin();
  assert.throws(() => assertUrlAllowed(plugin, 'https://evil.test/v1/videos', '创建请求'), /未在 manifest/);
  assert.throws(() => assertUrlAllowed(plugin, 'https://127.0.0.1/v1/videos', '创建请求'), /内网地址/);
  assert.throws(() => assertUrlAllowed(plugin, 'file:///etc/passwd', '创建请求'), /http\/https/);
  assert.equal(
    assertUrlAllowed(plugin, 'http://pro.ccode.vip/v1/videos', '创建请求'),
    'http://pro.ccode.vip/v1/videos',
  );
});

test('内网地址判定覆盖常见私有网段与元数据地址', () => {
  for (const host of ['localhost', '127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.1', '169.254.169.254', '::1']) {
    assert.equal(isLocallyScopedHost(host), true, `${host} 应判为内网`);
  }
  assert.equal(isLocallyScopedHost('pro.ccode.vip'), false);
});

// ===== 插件包自带的契约用例 =====
//
// 每个插件目录下的 fixtures/ 都在这里跑一遍：给定表单值断言请求体，
// 给定上游响应断言归一化结果。加插件时不用改这个测试。

test('所有已安装插件的 fixtures 全部通过', () => {
  const plugins = registry.listPlugins();
  assert.ok(plugins.length > 0, '至少应有一个已安装插件');
  for (const plugin of plugins) {
    const results = verifyPlugin(plugin);
    for (const result of results) {
      assert.ok(result.ok, `${plugin.id} / ${result.name}: ${result.error}`);
    }
  }
});

test('没有加载失败的插件目录', () => {
  assert.deepEqual(registry.listFailures(), []);
});

// ===== 多能力插件 / 赞助商供应商包 =====

test('纯文本/图像赞助商插件无需 ui.schema.json 与 provider.json 即可通过校验', () => {
  const result = validatePluginPackage({
    dirName: 'sponsor-demo',
    manifest: {
      apiVersion: 1,
      id: 'sponsor-demo',
      name: 'Demo Sponsor API',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['text', 'image'],
      description: '示例赞助商平台',
      credential: {
        source: 'client',
        label: 'API Key',
        defaultBaseUrl: 'https://api.sponsor-demo.test',
      },
      permissions: {
        hosts: ['api.sponsor-demo.test'],
      },
      sponsor: {
        badge: '赞助商',
        summary: '覆盖主流大模型',
        highlights: ['支持支付宝 / Visa'],
        perks: { title: '优惠码', code: 'NOVA10', url: 'https://sponsor-demo.test/promo' },
        links: [{ label: '官网', url: 'https://sponsor-demo.test' }],
      },
      provider: {
        defaultKind: 'openai-compatible',
        listProtocol: 'openai',
        presetModels: [
          { modelId: 'gpt-6.2', name: 'GPT 6.2', uses: ['text'], textProtocol: 'openai-responses' },
        ],
        modelRules: [
          { match: '^claude-', uses: ['text'], textProtocol: 'anthropic-messages' },
        ],
      },
    },
  });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.capabilities, ['text', 'image']);
  assert.equal(result.uiSchema, null);
});

test('文本/图像插件缺少 defaultBaseUrl、主机未申报或 modelRules 正则无效时被拦截', () => {
  const missingUrl = validatePluginPackage({
    dirName: 'bad-sponsor',
    manifest: {
      apiVersion: 1,
      id: 'bad-sponsor',
      name: 'Bad Sponsor',
      version: '1.0.0',
      capabilities: ['text'],
      credential: { source: 'client', label: 'API Key' },
      permissions: { hosts: ['api.bad.test'] },
    },
  });
  assert.equal(missingUrl.ok, false);
  assert.match(missingUrl.message, /defaultBaseUrl/);

  const badRule = validatePluginPackage({
    dirName: 'bad-regex',
    manifest: {
      apiVersion: 1,
      id: 'bad-regex',
      name: 'Bad Regex',
      version: '1.0.0',
      capabilities: ['image'],
      credential: { source: 'client', label: 'Key', defaultBaseUrl: 'https://other.bad.test' },
      permissions: { hosts: ['api.bad.test'] },
      provider: {
        modelRules: [{ match: '[unclosed', uses: ['image'] }],
      },
    },
  });
  assert.equal(badRule.ok, false);
  assert.match(badRule.message, /permissions\.hosts/);
  assert.match(badRule.message, /正则表达式/);
});

test('内置 ccode 插件完整加载并声明 text/image/video 三重能力与 15 个视频模型', () => {
  const plugin = registry.getPlugin('ccode');
  assert.ok(plugin, `ccode 应加载成功: ${JSON.stringify(registry.listFailures())}`);
  assert.deepEqual(plugin.capabilities, ['text', 'image', 'video']);
  assert.deepEqual(plugin.manifest.models.map(model => model.id).sort(), [
    'gemini-omni-1.2-flash', 'grok-imagine-video-1.5', 'kling-4.5', 'magi2', 'magi2.5', 'minimax-h3', 'muse-video', 'pixverse-v7',
    'seedance-2.0', 'seedance-2.0-fast', 'seedance-2.0-mini', 'seedance-2.5', 'seedance-2.5-flash', 'wan-3', 'wan-4',
  ]);
  assert.ok(plugin.manifest.models.every(model => model.price == null));
  const durations = plugin.uiSchema.fields.filter(field => field.durationLimit).map(field => field.kind);
  assert.deepEqual(durations, ['videos', 'audios']);

  const desc = registry.describeForClient(plugin);
  assert.equal(desc.name, 'Ccode API');
  assert.equal(desc.credential.defaultBaseUrl, 'https://api.ccode.vip');
  assert.equal(desc.credential.baseUrlEditable, false);
  assert.deepEqual(desc.capabilities, ['text', 'image', 'video']);
  assert.ok(desc.sponsor?.badge);
  assert.ok(desc.provider?.presetModels?.length > 0);
  assert.equal(registry.isHostAllowedForCapability('https://api.ccode.vip/v1/chat/completions', 'text'), true);
  assert.equal(registry.isHostAllowedForCapability('https://api.unknown.test/v1/chat/completions', 'text'), false);
});

test('双文件插件可自行命名分镜和时间线字段，校验范围并排除隐藏值', () => {
  const sample = registry.getPlugin('sora');
  const manifest = {
    ...sample.manifest,
    features: { durations: [5], aspectRatios: ['16:9'], customControls: [
      { key: 'timeline', type: 'switch', advanced: true, default: false },
      { key: 'segments', type: 'scenes', min: 4, max: 10, maxCount: 2, required: true, showIf: { timeline: [false] } },
      { key: 'cues', type: 'keyframes', durationField: 'seconds', required: true, showIf: { timeline: [true] } },
    ] },
  };
  const result = validatePluginPackage({ manifest, dirName: manifest.id, driver: sample.driver });
  assert.ok(result.ok, result.message);
  const input = fields => validateAndNormalizeInput({ manifest, uiSchema: result.uiSchema }, {
    model: manifest.models[0].id, fields: { prompt: 'test', ...fields },
  });
  const shot = time => ({ time, prompt: 'cut' });
  assert.deepEqual(input({ segments: [shot(4)], cues: [shot(6)] }).fields.segments, [shot(4)]);
  assert.throws(() => input({ segments: [shot(3)] }), InputError);
  assert.throws(() => input({ segments: [shot(4), shot(4), shot(4)] }), InputError);
  assert.equal(input({ timeline: true, segments: [shot(4)], cues: [shot(0), shot(4.5)] }).fields.segments, undefined);
  assert.throws(() => input({ timeline: true, cues: [shot(2), shot(2)] }), InputError);
  assert.throws(() => input({ timeline: true, cues: [shot(5)] }), InputError);
});

test('Ccode 高级选项只传递本次可见参数，续写和转正沿用上游任务 ID', () => {
  const plugin = registry.getPlugin('ccode');
  const request = (tier, resolution, fields, media = {}) => {
    const normalized = validateAndNormalizeInput(plugin, {
      facets: { tier, resolution }, fields: { prompt: 'test', mode: 'multi-reference', seconds: 5, aspectRatio: '16:9', ...fields }, media,
    });
    return plugin.driver.buildSubmit(buildContext({ plugin, ...normalized })).body;
  };
  const refs = { multiImage: ['/api/nova/plugin-media/one.png'] };
  const scenes = request('muse-video', '720P', {
    prompt: '', arrangement: 'scenes', scenes: [{ prompt: '@图1 走近', time: 7 }], generateAudio: false, audioPrompt: 'hidden',
  }, refs);
  assert.deepEqual(scenes.scenes, [{ prompt: '@Image1 走近', duration: 7 }]);
  assert.equal(scenes.prompt, '@Image1 走近');
  assert.equal(scenes.seconds, undefined);
  assert.equal(scenes.audio_prompt, undefined);
  const extend = request('muse-video', '1080P', { mode: 'extend', extendSource: 'task', previousTaskId: 'upstream-id' });
  assert.deepEqual(extend.previous_video, { task_id: 'upstream-id' });
  assert.throws(() => request('muse-video', '720P', { mode: 'extend' }), InputError);
  assert.throws(() => request('muse-video', '720P', { mode: 'edit' }), InputError);
  assert.equal(request('minimax-h3', '768P', { seed: 0 }).seed, 0);
  assert.throws(() => request('minimax-h3', '768P', { seed: 2147483648 }), InputError);
  const magi25 = request('magi2.5', '1080P', { aspectRatio: 'auto', seconds: 30, mode: 'first-last-frame', seed: 7 }, { firstFrame: ['/api/nova/plugin-media/a.png'], lastFrame: ['/api/nova/plugin-media/b.png'] });
  assert.equal(magi25.aspect_ratio, 'auto');
  assert.equal(magi25.first_frame, '/api/nova/plugin-media/a.png');
  assert.equal(magi25.last_frame, '/api/nova/plugin-media/b.png');
  assert.equal(magi25.seed, 7);
  assert.throws(() => request('grok-imagine-video-1.5', '1080P', {}, refs), InputError);
  assert.throws(() => request('kling-4.5', '480P', { draftTaskId: 'kd_sample' }), InputError);
  assert.deepEqual(request('kling-4.5', '1080P', { draftTaskId: 'kd_sample', watermark: true, returnLastFrame: true }), {
    model: 'kling-4.5', resolution: '1080p', draft_task_id: 'kd_sample', watermark: true, return_last_frame: true,
  });
  const response = { status: 'completed', video_url: 'https://example.org/clip', last_frame_url: 'https://example.org/frame',
    draft: { draft_task_id: 'kd_sample', upgrade_expires_at: 1800000000 } };
  const asset = plugin.driver.parseTaskResult(response, { model: 'kling-4.5' }).assets[0];
  assert.equal(asset.draftTaskId, 'kd_sample');
  assert.equal(asset.lastFrameUrl, response.last_frame_url);
  assert.equal(asset.upgradeExpiresAt, response.draft.upgrade_expires_at);
  response.draft.upgradable = false;
  assert.equal(plugin.driver.parseTaskResult(response, { model: 'kling-4.5' }).assets[0].draftTaskId, undefined);
});

test('内置供应商默认禁止修改 Base URL，仅在 manifest 显式开启时允许', () => {
  assert.equal(
    registry.resolveCredentialBaseUrlEditable({
      credential: { source: 'client', label: 'Key', defaultBaseUrl: 'https://api.sponsor.test' },
    }),
    false,
  );
  assert.equal(
    registry.resolveCredentialBaseUrlEditable({
      credential: {
        source: 'client',
        label: 'Key',
        defaultBaseUrl: 'https://api.sponsor.test',
        baseUrlEditable: true,
      },
    }),
    true,
  );
  assert.equal(
    registry.resolveCredentialBaseUrlEditable({
      credential: { source: 'client', label: 'Key' },
    }),
    true,
  );
  assert.equal(
    registry.resolveCredentialBaseUrlEditable({
      credential: { source: 'client', label: 'Key', baseUrlEditable: false },
    }),
    false,
  );

  const invalidEditable = validatePluginPackage({
    dirName: 'bad-url-editable',
    manifest: {
      apiVersion: 1,
      id: 'bad-url-editable',
      name: 'Bad Url Editable',
      version: '1.0.0',
      capabilities: ['text'],
      credential: {
        source: 'client',
        label: 'Key',
        defaultBaseUrl: 'https://api.sponsor.test',
        baseUrlEditable: 'yes',
      },
      permissions: { hosts: ['api.sponsor.test'] },
    },
  });
  assert.equal(invalidEditable.ok, false);
  assert.match(invalidEditable.message, /baseUrlEditable/);
});

test('内置 orcarouter 单文件供应商插件加载并路由 text/image 能力', () => {
  const plugin = registry.getPlugin('orcarouter');
  assert.ok(plugin, `orcarouter 应加载成功: ${JSON.stringify(registry.listFailures())}`);
  assert.deepEqual(plugin.capabilities, ['text', 'image']);

  const desc = registry.describeForClient(plugin);
  assert.equal(desc.name, 'OrcaRouter');
  assert.equal(desc.credential.defaultBaseUrl, 'https://api.orcarouter.ai/v1');
  assert.equal(desc.credential.baseUrlEditable, false);
  assert.match(desc.credential.helpUrl, /ref_e5d3f1237deee083dd71/);
  assert.deepEqual(desc.capabilities, ['text', 'image']);
  assert.ok(desc.sponsor?.badge);
  assert.ok(desc.provider?.presetModels?.length > 0);
  assert.ok(desc.provider?.modelRules?.length > 0);
  assert.equal(registry.isHostAllowedForCapability('https://api.orcarouter.ai/v1/chat/completions', 'text'), true);
  assert.equal(registry.isHostAllowedForCapability('https://api.orcarouter.ai/v1/models', 'image'), true);
  assert.equal(registry.isHostAllowedForCapability('https://api.orcarouter.ai/v1/videos', 'video'), false);
});

// ===== 插件多语言包（locales/*.json） =====

test('内置 ccode 与 orcarouter 插件加载 locales/en.json 并下发给前端', () => {
  const ccode = registry.getPlugin('ccode');
  assert.ok(ccode.locales?.en, 'ccode 应加载 locales/en.json');
  assert.equal(ccode.locales.en.sponsor?.badge, 'Nova Official');
  assert.ok(ccode.locales.en.models?.['wan-4']);
  const ccodeDesc = registry.describeForClient(ccode);
  assert.equal(ccodeDesc.locales?.en?.credential?.label, 'Video API Key');
  assert.equal(ccodeDesc.locales?.en?.uiSchema?.fields?.seconds?.suffix, 's');

  const orca = registry.getPlugin('orcarouter');
  assert.ok(orca.locales?.en, 'orcarouter 应加载 locales/en.json');
  assert.equal(orca.locales.en.sponsor?.badge, 'Sponsor');
  assert.equal(
    orca.locales.en.provider?.presetModels?.['orcarouter/free']?.name,
    'OrcaRouter Free (Free Route)',
  );
  const orcaDesc = registry.describeForClient(orca);
  assert.ok(orcaDesc.locales?.en?.provider?.presetModels);
});

test('validatePluginPackage 校验 locales 语言标签与内部结构', () => {
  const plugin = h3Plugin();
  const valid = validatePluginPackage({
    manifest: plugin.manifest,
    uiSchema: plugin.uiSchema,
    provider: plugin.provider,
    dirName: H3,
    locales: {
      en: {
        name: 'MiniMax H3',
        description: 'English translation',
        credential: { label: 'API Key' },
        sponsor: { badge: 'Official', highlights: ['Fast'] },
        provider: { presetModels: { 'demo-1': { name: 'Demo 1' } } },
        models: { 'minimax-h3-original-768p': { name: 'H3 768P' } },
        uiSchema: { fields: { prompt: { label: 'Prompt' } } },
      },
    },
  });
  assert.equal(valid.ok, true, valid.message);

  const invalid = validatePluginPackage({
    manifest: plugin.manifest,
    uiSchema: plugin.uiSchema,
    provider: plugin.provider,
    dirName: H3,
    locales: {
      bad_tag: { name: 'Invalid Tag' },
      en: {
        name: '   ',
        credential: [],
        sponsor: { highlights: 'not-array' },
        provider: { presetModels: [] },
        models: [],
        uiSchema: 'bad',
      },
    },
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.message, /locales\/bad_tag\.json/);
  assert.match(invalid.message, /locales\/en\.json\.name/);
  assert.match(invalid.message, /locales\/en\.json\.credential/);
  assert.match(invalid.message, /locales\/en\.json\.sponsor\.highlights/);
  assert.match(invalid.message, /locales\/en\.json\.provider\.presetModels/);
  assert.match(invalid.message, /locales\/en\.json\.models/);
  assert.match(invalid.message, /locales\/en\.json\.uiSchema/);
});

test('插件展示顺序稳定：priority 升序、未设置靠后、同值按 id 字典序', () => {
  const make = (id, priority) => ({
    id,
    manifest: { id, sponsor: priority === undefined ? { badge: '赞助商' } : { badge: '赞助商', priority } },
  });
  const plugins = [
    make('zulu'),
    make('orcarouter'),
    make('ccode', 0),
    make('88api', 5),
    make('sora', 5),
    make('alpha'),
  ];
  assert.deepEqual(
    plugins.sort(registry.comparePluginOrder).map((item) => item.id),
    ['ccode', '88api', 'sora', 'alpha', 'orcarouter', 'zulu'],
  );
  // 两个都没有 priority 时不能算出 NaN（Infinity - Infinity），顺序只由 id 决定
  assert.deepEqual(
    [make('b'), make('a')].sort(registry.comparePluginOrder).map((item) => item.id),
    ['a', 'b'],
  );
});
