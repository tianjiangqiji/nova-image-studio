const { BaseImageProvider } = require('./base-image-provider');

class MiniMaxH3ImageProvider extends BaseImageProvider {
  static matches(model) {
    return /^MiniMax-H3-Image(?:-Highspeed)?$/i.test(model);
  }

  async generate(apiKey, request, { baseUrl }) {
    if (request.mode !== 'text-to-image' || request.images?.length) {
      throw new Error('MiniMax H3 Image supports text prompts only.');
    }

    const payload = {
      model: request.model,
      prompt: request.prompt,
      response_format: 'b64_json',
      output_format: 'png',
    };
    if (request.customSize) {
      payload.size = request.customSize;
    } else {
      if (request.outputSize && request.outputSize !== 'auto') payload.area = request.outputSize;
      if (request.aspectRatio && request.aspectRatio !== 'auto') payload.aspect_ratio = request.aspectRatio;
    }

    // Each submission can be billed, including a replay after a redirect.
    const response = await this.fetchWithTimeout(`${baseUrl}/v1/images/generations`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(payload),
    });
    try {
      const text = await response.text();
      if (!response.ok) {
        throw new Error(`MiniMax H3 Image returned HTTP ${response.status}: ${this.getUpstreamErrorText(text, response.status)}`);
      }
      const data = JSON.parse(text);
      if (data.error) throw new Error(this.getMessageFromPayload(data) || 'MiniMax H3 Image generation failed.');
      const image = data.data?.[0];
      if (image?.error) throw new Error(this.getMessageFromPayload(image) || 'MiniMax H3 Image generation failed.');
      const result = this.normalizeImagePayloadValue(image?.b64_json || image?.url);
      if (!result) throw new Error('MiniMax H3 Image returned no image.');
      return result;
    } catch (error) {
      throw this.withImageErrorContext(error, 'MiniMax H3 Image generation', response);
    }
  }
}

module.exports = { MiniMaxH3ImageProvider };
