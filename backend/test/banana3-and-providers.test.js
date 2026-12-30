const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const { Banana3Provider } = require('../providers/banana3-provider');
const { GoogleGeminiProvider } = require('../providers/google-gemini-provider');
const { GrokImageProvider } = require('../providers/grok-image-provider');
const { OpenAiImageProvider } = require('../providers/openai-image-provider');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGMAAQAABQABDQottAAAAABJRU5ErkJggg==';
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="24"/></svg>';
const BACKEND_DIR = path.resolve(__dirname, '..');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function waitFor(predicate, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const value = await predicate();
      if (value) return value;
    } catch {
      // ignore startup polling errors
    }
    await new Promise(resolve => setTimeout(resolve, 40));
  }
  throw new Error('Timed out waiting for condition');
}

test('OSS GoogleGeminiProvider uses IMAGE modalities for relay and official hosts and parses URL parts', () => {
  const provider = new GoogleGeminiProvider();
  assert.deepEqual(provider.getResponseModalities('https://relay.example.com'), ['IMAGE']);
  assert.deepEqual(provider.getResponseModalities('https://generativelanguage.googleapis.com'), ['IMAGE']);
  assert.equal(
    provider.extractGeminiPayloads({
      candidates: [{
        content: {
          parts: [
            { text: 'ok https://r2.example.com/a.png。' },
            { file_data: { file_uri: 'https://r2.example.com/b.png' } },
          ],
        },
      }],
    }),
    'URL:https://r2.example.com/b.png',
  );
  assert.equal(
    provider.extractGeminiPayloads({
      candidates: [{ content: { parts: [{ text: '结果：https://r2.example.com/only.webp！' }] } }],
    }),
    'URL:https://r2.example.com/only.webp',
  );
});

test('OSS OpenAiImageProvider sets response_format=url for regular GPT models and keeps b64_json for antigravity', () => {
  const provider = new OpenAiImageProvider({
    getRequestAdvancedParams: () => ({ quality: 'high', background: 'auto' }),
  });
  const gptBody = JSON.parse(provider.createRequestInit('key', {
    model: 'gpt-image-2.6-sunburst',
    mode: 'text-to-image',
    prompt: 'icon',
    images: [],
  }, '1024x1024').body);
  assert.equal(gptBody.response_format, 'url');

  const gptEditForm = provider.createRequestInit('key', {
    model: 'gpt-image-2.6-sunburst',
    mode: 'image-to-image',
    prompt: 'refine',
    images: [{ data: PNG, mimeType: 'image/png' }],
  }, '1024x1024').body;
  assert.equal(gptEditForm.get('response_format'), 'url');

  const antiBody = JSON.parse(provider.createRequestInit('key', {
    model: 'gemini-3.1-flash-image',
    mode: 'text-to-image',
    prompt: 'poster',
    images: [],
  }, '3:4').body);
  assert.equal(antiBody.response_format, 'b64_json');

  const omittedJson = JSON.parse(provider.createRequestInit('key', {
    model: 'gpt-image-1',
    mode: 'text-to-image',
    prompt: 'icon',
    images: [],
    omitResponseFormat: true,
  }, '1024x1024').body);
  assert.equal('response_format' in omittedJson, false);

  const omittedEditForm = provider.createRequestInit('key', {
    model: 'gpt-image-1',
    mode: 'image-to-image',
    prompt: 'refine',
    images: [{ data: PNG, mimeType: 'image/png' }],
    omitResponseFormat: true,
  }, '1024x1024').body;
  assert.equal(omittedEditForm.has('response_format'), false);

  const omittedAnti = JSON.parse(provider.createRequestInit('key', {
    model: 'gemini-3.1-flash-image',
    mode: 'text-to-image',
    prompt: 'poster',
    images: [],
    omitResponseFormat: true,
  }, '3:4').body);
  assert.equal('response_format' in omittedAnti, false);

  const grokProvider = new GrokImageProvider();
  const grokOmitted = JSON.parse(grokProvider.createRequestInit('key', {
    model: 'grok-imagine-image',
    mode: 'text-to-image',
    prompt: 'icon',
    omitResponseFormat: true,
  }).body);
  assert.equal('response_format' in grokOmitted, false);
});

test('OSS Banana 3 matches IDs and handles 8K, thinkingLevel, upscale, multi-layer and SVG_LAYERING end-to-end', async t => {
  assert.ok(Banana3Provider.matches('gemini-nano-banana-3'));
  assert.equal(Banana3Provider.matches('gemini-2.5-flash-image'), false);

  const upstreamRequests = [];
  let port = 0;

  const upstream = http.createServer(async (req, res) => {
    if (req.url?.startsWith('/assets/')) {
      res.writeHead(200, { 'Content-Type': req.url.endsWith('.svg') ? 'image/svg+xml' : 'image/png' });
      res.end(req.url.endsWith('.svg') ? SVG : Buffer.from(PNG, 'base64'));
      return;
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    upstreamRequests.push({ path: req.url, body });

    if (req.url === '/v1beta/interactions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        outputs: [{ type: 'image', url: `http://127.0.0.1:${port}/assets/layered.svg`, mime_type: 'image/svg+xml' }],
      }));
      return;
    }

    if (body.generationConfig?.responseFormat?.image?.mimeType === 'IMAGE_PNG') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        candidates: [{
          content: {
            parts: [
              { fileData: { fileUri: `http://127.0.0.1:${port}/assets/bg.png` } },
              { fileData: { fileUri: `http://127.0.0.1:${port}/assets/fg.png` } },
            ],
          },
        }],
      }));
      return;
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      candidates: [{
        content: {
          parts: [{ fileData: { fileUri: `http://127.0.0.1:${port}/assets/out.png` } }],
        },
      }],
    }));
  });

  port = await listen(upstream);
  const probe = http.createServer();
  const backendPort = await listen(probe);
  await new Promise(resolve => probe.close(resolve));
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nova-banana3-'));

  const child = spawn(process.execPath, [path.resolve(BACKEND_DIR, 'server.js')], {
    cwd: tempDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(backendPort),
      NOVA_TASK_DB: path.join(tempDir, 'tasks.sqlite'),
      NOVA_IMAGE_DIR: path.join(tempDir, 'images'),
      NOVA_IMAGE_STREAM: 'false',
      NOVA_RATE_LIMIT_MAX_REQUESTS_PER_IP: '100',
      NOVA_RATE_LIMIT_MAX_REQUESTS_PER_API_KEY: '100',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk; });
  child.stderr.on('data', chunk => { logs += chunk; });

  t.after(async () => {
    if (child.exitCode === null) {
      const stopped = new Promise(resolve => child.once('exit', resolve));
      child.kill();
      await stopped;
    }
    upstream.closeAllConnections?.();
    await new Promise(resolve => upstream.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  const backendUrl = `http://127.0.0.1:${backendPort}`;
  const upstreamUrl = `http://127.0.0.1:${port}`;
  await waitFor(async () => {
    if (child.exitCode !== null) throw new Error(logs);
    return (await fetch(`${backendUrl}/api/nova/queue-status`)).ok;
  });

  async function submit(overrides) {
    const res = await fetch(`${backendUrl}/api/nova/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKey: 'mock-key',
        baseUrl: upstreamUrl,
        protocol: 'google',
        mode: 'text-to-image',
        prompt: 'product shot',
        model: 'gemini-nano-banana-3',
        parallelCount: 1,
        outputSize: '1K',
        aspectRatio: 'auto',
        images: [],
        ...overrides,
      }),
    });
    return { status: res.status, json: await res.json() };
  }

  async function runTask(overrides) {
    const created = await submit(overrides);
    assert.equal(created.status, 202, JSON.stringify(created));
    const task = await waitFor(async () => {
      const value = await (await fetch(`${backendUrl}/api/nova/tasks/${created.json.taskId}`)).json();
      return ['completed', 'failed'].includes(value.status) ? value : null;
    });
    assert.equal(task.status, 'completed', JSON.stringify(task) + logs);
    return { task, upstream: upstreamRequests.at(-1) };
  }

  const std = await runTask({
    outputSize: '8K',
    gptImageQuality: 'medium',
    banana3Feature: 'transparent',
  });
  assert.deepEqual(std.upstream.body.generationConfig.responseModalities, ['IMAGE']);
  assert.equal(std.upstream.body.generationConfig.imageConfig.imageSize, '8K');
  assert.equal(std.upstream.body.generationConfig.imageConfig.background, 'TRANSPARENT');
  assert.equal(std.upstream.body.generationConfig.thinkingConfig.thinkingLevel, 'MEDIUM');

  const upscale = await runTask({
    mode: 'image-to-image',
    prompt: 'must be ignored completely',
    outputSize: '8K',
    aspectRatio: '16:9',
    banana3Feature: 'upscale',
    images: [{ data: PNG, mimeType: 'image/png' }],
  });
  assert.equal(upscale.upstream.body.generationConfig.imageConfig.task, 'UPSCALE');
  assert.equal('aspectRatio' in upscale.upstream.body.generationConfig.imageConfig, false);
  assert.equal(upscale.upstream.body.contents[0].parts.some(p => 'text' in p), false);

  const layers = await runTask({ banana3Feature: 'multi-layer', outputSize: '2K' });
  assert.equal(layers.task.result.images.length, 2);
  const secondLayer = await fetch(backendUrl + layers.task.result.images[1].slice(4));
  assert.equal(secondLayer.status, 200);

  const svgRes = await runTask({ gptImageOutputFormat: 'svg', outputSize: '2K', gptImageQuality: 'high' });
  assert.equal(svgRes.upstream.path, '/v1beta/interactions');
  assert.equal(svgRes.upstream.body.generation_config.image_config.task, 'SVG_LAYERING');
  const svgFile = await fetch(backendUrl + svgRes.task.result.images[0].slice(4));
  assert.equal(svgFile.headers.get('content-type'), 'image/svg+xml');
});
