const { BaseImageProvider } = require('./base-image-provider');
const { extractChatImagePayload } = require('../image-output');

/**
 * xAI Grok Imagine 系列协议调用器：统一显式传 response_format: 'url'。
 */
class GrokImageProvider extends BaseImageProvider {
  resolveResolution(outputSize) {
    if (outputSize === '2K' || outputSize === '2k') return '2k';
    if (outputSize === '1K' || outputSize === '1k') return '1k';
    return undefined;
  }

  resolveAspectRatio(aspectRatio) {
    if (!aspectRatio || aspectRatio === 'auto') return undefined;
    return String(aspectRatio);
  }

  toImageDataUrl(img) {
    if (!img || typeof img !== 'object') return '';
    if (typeof img.dataUrl === 'string' && img.dataUrl.startsWith('data:')) return img.dataUrl;
    const mimeType = img.mimeType || 'image/png';
    const raw = typeof img.data === 'string' ? img.data : '';
    if (!raw) return '';
    if (raw.startsWith('data:') || /^https?:\/\//i.test(raw)) return raw;
    return `data:${mimeType};base64,${raw}`;
  }

  createRequestInit(apiKey, request, options = {}) {
    const stream = Boolean(options.stream);
    const aspectRatio = this.resolveAspectRatio(request.aspectRatio);
    const resolution = this.resolveResolution(request.outputSize);
    const images = Array.isArray(request.images) ? request.images : [];
    const isGrok2 = String(request.model || '').toLowerCase() === 'grok-imagine-image-2.0';

    const payload = {
      model: request.model,
      prompt: request.prompt,
      ...(!request.omitResponseFormat ? { response_format: 'url' } : {}),
      ...(stream ? { stream: true } : {}),
      ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
      ...(resolution ? { resolution } : {}),
      ...(isGrok2 && (request.gptImageQuality === 'low' || request.gptImageQuality === 'medium')
        ? { quality: request.gptImageQuality }
        : {}),
    };

    if (request.mode === 'image-to-image') {
      if (images.length === 0) throw new Error('图生图模式需要至少一张参考图');
      const dataUrls = images.map(img => this.toImageDataUrl(img)).filter(Boolean);
      if (dataUrls.length === 0) throw new Error('参考图数据无效');
      const maxGrokRefs = isGrok2 ? 5 : 3;
      if (dataUrls.length > maxGrokRefs) {
        throw new Error(`Grok 图生图最多支持 ${maxGrokRefs} 张参考图`);
      }
      payload.images = dataUrls.map(url => ({ type: 'image_url', url }));
    }

    return {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    };
  }

  async generate(apiKey, request, options = {}) {
    const endpoint = request.mode === 'image-to-image' ? '/v1/images/edits' : '/v1/images/generations';
    const response = await this.fetchWithTimeout(
      `${options.baseUrl}${endpoint}`,
      this.createRequestInit(apiKey, request, options),
    );
    try {
      return await this.parseOpenAiImageResponse(response, extractChatImagePayload);
    } catch (error) {
      throw this.withImageErrorContext(error, '生成请求', response);
    }
  }
}

module.exports = { GrokImageProvider };
