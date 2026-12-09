const { BaseImageProvider } = require('./base-image-provider');
const { extractChatImagePayload } = require('../image-output');
const {
  DEFAULT_ARK_BASE_URL,
  buildDoubaoImagesUrl,
  resolveDoubaoImageSize,
  buildDoubaoImagePayload,
} = require('../doubao');

/**
 * 火山方舟豆包 Seedream 协议调用器：默认请求 response_format: 'url'，避免大体积 Base64。
 */
class DoubaoImageProvider extends BaseImageProvider {
  constructor(options = {}) {
    super(options);
    this.resolveBaseSize = options.resolveBaseSize;
  }

  async generate(apiKey, request, options = {}) {
    const baseUrl = options.baseUrl || DEFAULT_ARK_BASE_URL;
    const url = buildDoubaoImagesUrl(baseUrl);
    const size = resolveDoubaoImageSize(request, this.resolveBaseSize);
    const payload = buildDoubaoImagePayload(request, size);
    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });
    try {
      return await this.parseOpenAiImageResponse(response, extractChatImagePayload);
    } catch (error) {
      throw this.withImageErrorContext(error, '生成请求', response);
    }
  }
}

module.exports = { DoubaoImageProvider };
