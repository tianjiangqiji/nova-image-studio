const { BaseImageProvider } = require('./base-image-provider');

// Aspect ratios each model accepts, from GET https://api.imagine.art/v1/models.
// The API rejects unknown input fields, so nothing else is sent.
const ASPECT_RATIOS = {
  'imagineart-2.0': ['1:1', '9:16', '16:9', '4:3', '3:4', '2:3', '3:2', '21:9', '4:5', '5:4'],
  'imagineart-1.5': ['1:1', '9:16', '16:9', '4:3', '3:4', '1:3', '3:1', '2:3', '3:2'],
  'imagineart-1.5-pro': ['1:1', '9:16', '16:9', '4:3', '3:4', '1:3', '3:1', '2:3', '3:2'],
};

/**
 * ImagineArt text-to-image: submit to /v1/image/generate, then poll
 * /v1/generations/{id}/status. There is no OpenAI-style images endpoint
 * and no text model, so this only covers the image workbench.
 * Edit models need public image URLs; Nova reference images are local
 * data, so image-to-image is rejected here instead of failing upstream.
 */
class ImagineArtImageProvider extends BaseImageProvider {
  constructor(deps = {}) {
    super(deps);
    this.sleep = deps.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.pollIntervalMs = deps.pollIntervalMs ?? 3000;
    this.maxPollMs = deps.maxPollMs ?? 10 * 60 * 1000;
  }

  static matches(model) {
    // Any imagineart-* id routes here: wired models generate, the rest
    // (edit, enhance, frame) get a clear refusal instead of an
    // OpenAI-shaped request against the ImagineArt base URL.
    return String(model || '').toLowerCase().startsWith('imagineart-');
  }

  async readJson(response, label) {
    const text = await response.text();
    const data = this.parseJsonSafely(text);
    if (!response.ok) {
      throw new Error(`${label} returned HTTP ${response.status}: ${this.getUpstreamErrorText(text, response.status)}`);
    }
    if (!data) throw new Error(`${label} returned invalid JSON.`);
    return data;
  }

  async generate(apiKey, request, { baseUrl }) {
    const model = String(request.model || '').toLowerCase();
    if (model.endsWith('-edit')) {
      throw new Error('ImagineArt edit models need public image URLs; reference-image editing is not wired up yet. Pick imagineart-2.0 for text-to-image.');
    }
    if (!Object.prototype.hasOwnProperty.call(ASPECT_RATIOS, model)) {
      throw new Error(`ImagineArt model ${model} is not wired up here; imagineart-2.0, imagineart-1.5-pro and imagineart-1.5 work for text-to-image.`);
    }
    if (request.mode !== 'text-to-image' || request.images?.length) {
      throw new Error('ImagineArt image models here support text prompts only; reference images are not wired up yet.');
    }
    const prompt = String(request.prompt || '').trim();
    if (!prompt) throw new Error('ImagineArt needs a prompt.');
    if (prompt.length > 2000) throw new Error('ImagineArt prompts are limited to 2000 characters.');

    const input = { prompt };
    const aspectRatio = request.aspectRatio;
    if (aspectRatio && aspectRatio !== 'auto') {
      if (!ASPECT_RATIOS[model].includes(aspectRatio)) {
        throw new Error(`${model} does not accept aspect ratio ${aspectRatio}. Pick one of: ${ASPECT_RATIOS[model].join(', ')}.`);
      }
      input.aspect_ratio = aspectRatio;
    }

    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };
    // Each submission can be billed, including a replay after a redirect.
    const submitResponse = await this.fetchWithTimeout(`${baseUrl}/v1/image/generate`, {
      method: 'POST',
      redirect: 'error',
      headers,
      body: JSON.stringify({ model, input }),
    });
    let generation;
    try {
      const submitted = await this.readJson(submitResponse, 'ImagineArt image generation');
      generation = submitted.data || submitted;
      if (!generation?.id) {
        throw new Error(this.getMessageFromPayload(submitted) || 'ImagineArt returned no generation id.');
      }
    } catch (error) {
      throw this.withImageErrorContext(error, 'ImagineArt image generation', submitResponse);
    }

    const deadline = Date.now() + this.maxPollMs;
    while (generation.status !== 'completed') {
      if (generation.status === 'failed') {
        throw new Error(this.getMessageFromPayload(generation) || 'ImagineArt image generation failed.');
      }
      if (Date.now() >= deadline) {
        throw new Error(`ImagineArt image generation timed out (generation ${generation.id}, last status ${generation.status || 'unknown'}).`);
      }
      await this.sleep(this.pollIntervalMs);
      const statusResponse = await this.fetchWithTimeout(
        `${baseUrl}/v1/generations/${encodeURIComponent(generation.id)}/status`,
        { method: 'GET', redirect: 'error', headers },
      );
      // A rate-limited poll is not a failed generation; wait for the next round.
      if (statusResponse.status === 429) continue;
      try {
        const polled = await this.readJson(statusResponse, 'ImagineArt generation status');
        generation = polled.data || polled;
      } catch (error) {
        throw this.withImageErrorContext(error, 'ImagineArt generation status', statusResponse);
      }
    }

    const result = this.normalizeImagePayloadValue(generation.images?.[0]?.url);
    if (!result) throw new Error('ImagineArt returned no image.');
    return result;
  }
}

module.exports = { ImagineArtImageProvider };
