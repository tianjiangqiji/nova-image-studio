const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const BACKEND_DIR = path.resolve(__dirname, '..');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function close(server) {
  server.closeAllConnections?.();
  return new Promise(resolve => server.close(resolve));
}

async function waitFor(predicate, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw lastError || new Error('Timed out waiting for condition');
}

async function stopBackend(child) {
  if (child.exitCode !== null) return;
  child.kill('SIGTERM');
  const stopped = await Promise.race([
    new Promise(resolve => child.once('exit', () => resolve(true))),
    new Promise(resolve => setTimeout(() => resolve(false), 3000)),
  ]);
  if (!stopped && child.exitCode === null) {
    child.kill('SIGKILL');
    await new Promise(resolve => child.once('exit', resolve));
  }
}

function setupTempPluginsDir(tempDir) {
  const pluginsDir = path.join(tempDir, 'plugins');
  const textPluginDir = path.join(pluginsDir, 'sponsor-text');
  fs.mkdirSync(textPluginDir, { recursive: true });
  fs.writeFileSync(
    path.join(textPluginDir, 'manifest.json'),
    JSON.stringify({
      apiVersion: 1,
      id: 'sponsor-text',
      name: 'Text Sponsor',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['text'],
      description: '仅文本赞助商',
      credential: {
        source: 'client',
        label: 'API Key',
        defaultBaseUrl: 'https://text-only.example.com',
      },
      permissions: {
        hosts: ['text-only.example.com'],
      },
    }),
    'utf8',
  );

  const imagePluginDir = path.join(pluginsDir, 'sponsor-image');
  fs.mkdirSync(imagePluginDir, { recursive: true });
  fs.writeFileSync(
    path.join(imagePluginDir, 'manifest.json'),
    JSON.stringify({
      apiVersion: 1,
      id: 'sponsor-image',
      name: 'Image Sponsor',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['image'],
      description: '仅图片赞助商',
      credential: {
        source: 'client',
        label: 'API Key',
        defaultBaseUrl: 'https://image-only.example.com',
      },
      permissions: {
        hosts: ['image-only.example.com'],
      },
    }),
    'utf8',
  );

  const videoPluginDir = path.join(pluginsDir, 'video-locked');
  fs.mkdirSync(videoPluginDir, { recursive: true });
  fs.writeFileSync(
    path.join(videoPluginDir, 'manifest.json'),
    JSON.stringify({
      apiVersion: 1,
      id: 'video-locked',
      name: 'Video Locked',
      version: '1.0.0',
      kind: 'video',
      mode: 'script',
      capabilities: ['video'],
      description: '默认禁止修改 Base URL 的视频插件',
      credential: {
        source: 'client',
        label: 'API Key',
        defaultBaseUrl: 'https://video-locked.example.com',
      },
      permissions: {
        hosts: ['video-locked.example.com', 'allowed-extra.example.com'],
      },
      models: [{ id: 'video-locked-1', name: 'Video Locked 1' }],
    }),
    'utf8',
  );
  fs.writeFileSync(
    path.join(videoPluginDir, 'index.js'),
    "module.exports = { buildSubmit: () => ({ method: 'POST', url: '/v1/videos', body: {} }) };\n",
    'utf8',
  );

  return pluginsDir;
}

async function startLockedBackend(t, { locked }) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-lock-providers-'));
  const pluginsDir = setupTempPluginsDir(tempDir);
  const envFile = path.join(tempDir, '.env');
  fs.writeFileSync(envFile, `NOVA_LOCK_PROVIDERS=${locked ? 'true' : 'false'}\n`, 'utf8');

  const portProbe = http.createServer();
  const backendPort = await listen(portProbe);
  await close(portProbe);

  const child = spawn(process.execPath, [path.join(BACKEND_DIR, 'server.js')], {
    cwd: tempDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(backendPort),
      NOVA_TASK_DB: path.join(tempDir, 'tasks.sqlite'),
      NOVA_IMAGE_DIR: path.join(tempDir, 'images'),
      NOVA_PLUGINS_DIR: pluginsDir,
      NOVA_LOCK_PROVIDERS: locked ? 'true' : 'false',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let backendOutput = '';
  child.stdout.on('data', chunk => { backendOutput += chunk; });
  child.stderr.on('data', chunk => { backendOutput += chunk; });

  t.after(async () => {
    await stopBackend(child);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const backendUrl = `http://127.0.0.1:${backendPort}`;
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error(`Backend exited early:\n${backendOutput}`);
    const response = await fetch(`${backendUrl}/api/nova/queue-status`);
    return response.ok;
  });
  return { backendUrl, envFile, backendOutput: () => backendOutput };
}

test('NOVA_LOCK_PROVIDERS=true 暴露锁定状态并按能力拦截所有未授权外部供应商请求', async t => {
  const { backendUrl, envFile, backendOutput } = await startLockedBackend(t, { locked: true });

  // 1. /api/nova/config 与 /api/nova/plugins 均返回 providersLocked: true 且正确加载纯文本/图片插件
  const cfg = await (await fetch(`${backendUrl}/api/nova/config`)).json();
  assert.equal(cfg.providersLocked, true, backendOutput());

  const pluginsPayload = await (await fetch(`${backendUrl}/api/nova/plugins`)).json();
  assert.equal(pluginsPayload.providersLocked, true);
  assert.deepEqual(pluginsPayload.failures, []);
  const textPlugin = pluginsPayload.plugins.find(p => p.id === 'sponsor-text');
  assert.ok(textPlugin);
  assert.deepEqual(textPlugin.capabilities, ['text']);
  assert.equal(textPlugin.uiSchema, null);

  // 2. 拦截未申报外部 URL 的图像生成、图片编辑代理、文本代理与模型查询
  const externalTaskRes = await fetch(`${backendUrl}/api/nova/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: 'sk-test',
      baseUrl: 'https://evil.external.com/v1',
      protocol: 'openai',
      mode: 'text-to-image',
      prompt: 'a cat',
      model: 'gpt-image-2',
      parallelCount: 1,
    }),
  });
  assert.equal(externalTaskRes.status, 403);
  assert.equal((await externalTaskRes.json()).code, 'PROVIDER_LOCKED');

  const externalTextRes = await fetch(`${backendUrl}/api/nova/proxy/text`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protocol: 'openai-chat-completions',
      baseUrl: 'https://evil.external.com/v1',
      apiKey: 'sk-test',
      model: 'gpt-4o',
      requestBody: { messages: [] },
    }),
  });
  assert.equal(externalTextRes.status, 403);
  assert.equal((await externalTextRes.json()).code, 'PROVIDER_LOCKED');

  const externalModelsRes = await fetch(`${backendUrl}/api/nova/proxy/models`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      baseUrl: 'https://evil.external.com/v1',
      apiKey: 'sk-test',
      protocol: 'openai',
    }),
  });
  assert.equal(externalModelsRes.status, 403);

  const externalEditRes = await fetch(`${backendUrl}/api/nova/proxy/image-edit`, {
    method: 'POST',
    headers: {
      'x-nova-base-url': 'https://evil.external.com/v1',
      'x-nova-api-key': 'sk-test',
      'content-type': 'multipart/form-data; boundary=test',
    },
    body: '--test--\r\n',
  });
  assert.equal(externalEditRes.status, 403);

  // 3. 能力隔离：只声明 text 能力的插件主机不能用于生图任务；无 video 能力的插件不能提交视频任务
  const crossCapabilityTaskRes = await fetch(`${backendUrl}/api/nova/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      apiKey: 'sk-test',
      baseUrl: 'https://text-only.example.com/v1',
      protocol: 'openai',
      mode: 'text-to-image',
      prompt: 'a cat',
      model: 'gpt-image-2',
      parallelCount: 1,
    }),
  });
  assert.equal(crossCapabilityTaskRes.status, 403);
  assert.equal((await crossCapabilityTaskRes.json()).code, 'PROVIDER_LOCKED');

  const nonVideoPluginTaskRes = await fetch(`${backendUrl}/api/nova/plugin-tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pluginId: 'sponsor-text',
      apiKey: 'sk-test',
      model: 'any',
      fields: {},
      facets: {},
      media: {},
    }),
  });
  assert.equal(nonVideoPluginTaskRes.status, 400);
  assert.equal((await nonVideoPluginTaskRes.json()).code, 'PLUGIN_UNSUPPORTED_CAPABILITY');

  // 4. 修改 .env 解除锁定后在 TTL (~1s) 内热生效
  fs.writeFileSync(envFile, 'NOVA_LOCK_PROVIDERS=false\n', 'utf8');
  await waitFor(async () => {
    const nextCfg = await (await fetch(`${backendUrl}/api/nova/config`)).json();
    return nextCfg.providersLocked === false;
  }, 5000);

  // 5. 即使解除 NOVA_LOCK_PROVIDERS，manifest 未显式开放 baseUrlEditable 时仍拒绝篡改 defaultBaseUrl
  const lockedPluginUrlRes = await fetch(`${backendUrl}/api/nova/plugin-tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pluginId: 'video-locked',
      apiKey: 'sk-test',
      baseUrl: 'https://allowed-extra.example.com',
      model: 'video-locked-1',
      fields: { prompt: 'hello', aspectRatio: '16:9', seconds: 5 },
      facets: { targetModel: 'video-locked-1' },
      media: {},
    }),
  });
  assert.equal(lockedPluginUrlRes.status, 403);
  assert.equal((await lockedPluginUrlRes.json()).code, 'PLUGIN_BASE_URL_LOCKED');
});
