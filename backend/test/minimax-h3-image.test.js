const assert = require('node:assert/strict');
const test = require('node:test');
const { createImageRouter } = require('../providers/image-router');

const request = {
  protocol: 'openai',
  mode: 'text-to-image',
  prompt: 'A red umbrella',
  model: 'MiniMax-H3-Image',
  outputSize: '2K',
  aspectRatio: '3:2',
};

test('H3 sends one generation request per image with the selected regional base URL', async () => {
  for (const [baseUrl, model, image, result] of [
    ['https://api.minimax.io', 'MiniMax-H3-Image', { b64_json: 'YQ==' }, 'YQ=='],
    ['https://api.minimax.cn', 'MiniMax-H3-Image-Highspeed', { url: 'https://example.com/image.png' }, 'URL:https://example.com/image.png'],
  ]) {
    const calls = [];
    const router = createImageRouter({ fetchWithTimeout: async (url, init) => {
      calls.push({ url, init });
      return Response.json({ data: [image], request_id: 'example' });
    } });
    assert.equal(await router.generate('example', { ...request, model }, { baseUrl }), result);
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    assert.equal(url, baseUrl + '/v1/images/generations');
    assert.equal(init.method, 'POST');
    assert.equal(init.headers.Authorization, 'Bearer example');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(JSON.parse(init.body), {
      model, prompt: request.prompt, area: '2K', aspect_ratio: '3:2',
      output_format: 'png', response_format: 'b64_json',
    });
  }
});

test('H3 sends explicit dimensions without area or aspect ratio', async () => {
  const router = createImageRouter({ fetchWithTimeout: async (_, init) => {
    const payload = JSON.parse(init.body);
    assert.equal(payload.size, '1536x1024');
    assert.ok(!('area' in payload) && !('aspect_ratio' in payload));
    return Response.json({ data: [{ b64_json: 'YQ==' }] });
  } });
  await router.generate('example', { ...request, customSize: '1536x1024' }, { baseUrl: 'https://api.minimax.cn' });
});

test('H3 surfaces image and HTTP errors without a second submission', async () => {
  for (const [status, payload, message] of [
    [200, { data: [{ error: { code: '1027', message: 'image withheld' } }] }, /image withheld/],
    [422, { error: { type: 'unprocessable_entity_error', message: 'stream unsupported' } }, /422.*stream unsupported/],
    [200, { data: [] }, /returned no image/],
  ]) {
    let calls = 0;
    const router = createImageRouter({ fetchWithTimeout: async () => {
      calls++;
      return Response.json(payload, { status });
    } });
    await assert.rejects(router.generate('example', request, { baseUrl: 'https://api.minimax.io' }), message);
    assert.equal(calls, 1);
  }
});

test('H3 rejects reference images before contacting the endpoint', async () => {
  const router = createImageRouter({ fetchWithTimeout: () => assert.fail('unexpected generation') });
  await assert.rejects(router.generate('example', { ...request, mode: 'image-to-image' }, {}), /text prompts only/);
  await assert.rejects(router.generate('example', { ...request, images: [{}] }, {}), /text prompts only/);
});
