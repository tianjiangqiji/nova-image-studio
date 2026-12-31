const assert = require('node:assert/strict');
const test = require('node:test');
const { createImageRouter } = require('../providers/image-router');

const request = {
  protocol: 'openai',
  mode: 'text-to-image',
  prompt: 'A red umbrella over a rainy street',
  model: 'imagineart-2.0',
  aspectRatio: '16:9',
};
const baseUrl = 'https://api.imagine.art';
const noSleep = async () => {};

test('ImagineArt submits once, polls, and returns the image URL', async () => {
  const calls = [];
  const router = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: async (url, init) => {
      calls.push({ url, init });
      if (url.endsWith('/v1/image/generate')) {
        return Response.json(
          { status: 'success', data: { id: 'gen-1', status: 'pending' } },
          { status: 202 },
        );
      }
      if (calls.length === 2) {
        return Response.json({ status: 'success', data: { id: 'gen-1', status: 'processing' } });
      }
      return Response.json({
        status: 'success',
        data: { id: 'gen-1', status: 'completed', images: [{ url: 'https://example.com/out.png' }] },
      });
    },
  });

  const result = await router.generate('example', request, { baseUrl });
  assert.equal(result, 'URL:https://example.com/out.png');
  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, `${baseUrl}/v1/image/generate`);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer example');
  assert.deepEqual(JSON.parse(calls[0].init.body), {
    model: 'imagineart-2.0',
    input: { prompt: request.prompt, aspect_ratio: '16:9' },
  });
  assert.equal(calls[1].url, `${baseUrl}/v1/generations/gen-1/status`);
  assert.equal(calls[1].init.method, 'GET');
});

test('ImagineArt omits aspect_ratio for auto and accepts the 1.5 ratio set', async () => {
  const bodies = [];
  const router = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: async (url, init) => {
      if (url.endsWith('/v1/image/generate')) {
        bodies.push(JSON.parse(init.body));
        return Response.json({ data: { id: 'gen-2', status: 'completed', images: [{ url: 'https://example.com/a.png' }] } });
      }
      throw new Error('completed submit should not poll');
    },
  });
  await router.generate('example', { ...request, aspectRatio: 'auto' }, { baseUrl });
  await router.generate(
    'example',
    { ...request, model: 'imagineart-1.5-pro', aspectRatio: '3:1' },
    { baseUrl },
  );
  assert.deepEqual(bodies[0].input, { prompt: request.prompt });
  assert.equal(bodies[1].input.aspect_ratio, '3:1');
});

test('ImagineArt rejects bad ratios, reference images, and long prompts before submitting', async () => {
  const router = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: () => assert.fail('unexpected request'),
  });
  // 21:9 exists on imagineart-2.0 but not on the 1.5 models.
  await assert.rejects(
    router.generate('example', { ...request, model: 'imagineart-1.5', aspectRatio: '21:9' }, { baseUrl }),
    /does not accept aspect ratio 21:9/,
  );
  await assert.rejects(
    router.generate('example', { ...request, mode: 'image-to-image', images: [{}] }, { baseUrl }),
    /text prompts only/,
  );
  await assert.rejects(
    router.generate('example', { ...request, prompt: 'x'.repeat(2001) }, { baseUrl }),
    /2000 characters/,
  );
  // The edit model routes here too, so it gets a clear refusal instead of
  // an OpenAI-shaped request against the ImagineArt base URL.
  await assert.rejects(
    router.generate('example', { ...request, model: 'imagineart-2.0-edit' }, { baseUrl }),
    /edit models need public image URLs/,
  );
  await assert.rejects(
    router.generate('example', { ...request, model: 'imagineart-image-enhance' }, { baseUrl }),
    /is not wired up here/,
  );
});

test('ImagineArt surfaces submit and generation failures without resubmitting', async () => {
  let submits = 0;
  const httpFail = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: async () => {
      submits += 1;
      return Response.json({ message: 'out of credits' }, { status: 402 });
    },
  });
  await assert.rejects(httpFail.generate('example', request, { baseUrl }), /402.*out of credits/);
  assert.equal(submits, 1);

  const genFail = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: async (url) => (url.endsWith('/v1/image/generate')
      ? Response.json({ data: { id: 'gen-3', status: 'pending' } }, { status: 202 })
      : Response.json({ data: { id: 'gen-3', status: 'failed', message: 'prompt rejected' } })),
  });
  await assert.rejects(genFail.generate('example', request, { baseUrl }), /prompt rejected/);
});

test('ImagineArt keeps polling through a rate-limited status check', async () => {
  let polls = 0;
  const router = createImageRouter({
    sleep: noSleep,
    fetchWithTimeout: async (url) => {
      if (url.endsWith('/v1/image/generate')) {
        return Response.json({ data: { id: 'gen-4', status: 'pending' } }, { status: 202 });
      }
      polls += 1;
      if (polls === 1) return Response.json({ message: 'slow down' }, { status: 429 });
      return Response.json({ data: { id: 'gen-4', status: 'completed', images: [{ url: 'https://example.com/b.png' }] } });
    },
  });
  assert.equal(await router.generate('example', request, { baseUrl }), 'URL:https://example.com/b.png');
  assert.equal(polls, 2);
});
