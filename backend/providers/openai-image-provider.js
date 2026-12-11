const { BaseImageProvider } = require('./base-image-provider');
const { buildImageOutputPrompt, extractChatImagePayload } = require('../image-output');

function isAntigravityGeminiImageModel(model) {
  const id = String(model || '').toLowerCase();
  return id.includes('gemini') && id.includes('image');
}

function getAntigravityGeminiImageSize(outputSize) {
  const normalized = String(outputSize || '').trim().toUpperCase();
  if (normalized === '4K') return '4K';
  if (normalized === '2K') return '2K';
  return '1K';
}

function getAntigravityGeminiQuality(outputSize) {
  const imageSize = getAntigravityGeminiImageSize(outputSize);
  if (imageSize === '4K') return 'hd';
  if (imageSize === '2K') return 'medium';
  if (imageSize === '1K') return 'standard';
  return undefined;
}

/**
 * 开源版 OpenAI Images / GPT Image 及 Antigravity Gemini (/v1/images/*) 协议调用器。
 * 常规 OpenAI 生图与图生图默认显式传 response_format: 'url'；原生 SVG/GIF 与 Antigravity 网关保持各自协议。
 */
class OpenAiImageProvider extends BaseImageProvider {
  constructor(options = {}) {
    super(options);
    this.resolveGptSize = options.resolveGptSize || (() => undefined);
    this.resolveAntigravityAspectRatio = options.resolveAntigravityAspectRatio || (() => '1:1');
    this.getRequestAdvancedParams = options.getRequestAdvancedParams || (() => undefined);
    this.streamEnabled = options.streamEnabled !== false;
    this.partialImages = Number.isInteger(options.partialImages) ? options.partialImages : 1;
  }

  resolveSize(request) {
    if (isAntigravityGeminiImageModel(request.model)) {
      return this.resolveAntigravityAspectRatio(request);
    }
    return this.resolveGptSize(request);
  }

  createRequestInit(apiKey, request, resolvedSize, options = {}) {
    const prompt = buildImageOutputPrompt(request);
    const antigravityGemini = isAntigravityGeminiImageModel(request.model);
    const advancedParams = antigravityGemini ? null : this.getRequestAdvancedParams(request);
    const nativeOutput = request.gptImageOutputFormat === 'svg' || request.gptImageOutputFormat === 'gif';
    const stream = !antigravityGemini && !nativeOutput && Boolean(options.stream);
    const partialImages = antigravityGemini || nativeOutput
      ? 0
      : Math.min(3, Math.max(0, Number(options.partialImages) || 0));
    const antigravityImageSize = antigravityGemini ? getAntigravityGeminiImageSize(request.outputSize) : undefined;
    const antigravityQuality = antigravityGemini ? getAntigravityGeminiQuality(request.outputSize) : undefined;

    if (request.mode === 'image-to-image') {
      if (antigravityGemini) {
        const formData = new FormData();
        formData.append('model', request.model);
        formData.append('prompt', prompt);
        formData.append('n', '1');
        if (resolvedSize) {
          formData.append('size', resolvedSize);
          formData.append('aspect_ratio', resolvedSize);
        }
        if (antigravityQuality) formData.append('quality', antigravityQuality);
        if (antigravityImageSize) {
          formData.append('image_size', antigravityImageSize);
          formData.append('imageSize', antigravityImageSize);
        }
        for (const [index, img] of (request.images || []).entries()) {
          const mimeType = img.mimeType || 'image/png';
          const extension = mimeType.split('/')[1] || 'png';
          const bytes = Buffer.from(img.data, 'base64');
          const blob = new Blob([bytes], { type: mimeType });
          const filename = `image-${index}.${extension}`;
          if (index === 0) formData.append('image', blob, filename);
          formData.append(`image${index + 1}`, blob, filename);
        }
        return {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}` },
          body: formData,
        };
      }

      const formData = new FormData();
      formData.append('model', request.model);
      formData.append('prompt', prompt);
      formData.append('n', '1');
      if (!nativeOutput && !request.omitResponseFormat) formData.append('response_format', 'url');
      if (stream) {
        formData.append('stream', 'true');
        if (partialImages > 0) formData.append('partial_images', String(partialImages));
      }
      if (advancedParams) {
        formData.append('quality', advancedParams.quality);
        formData.append('background', advancedParams.background);
        formData.append('output_format', 'png');
      }
      if (resolvedSize) formData.append('size', resolvedSize);
      for (const [index, img] of (request.images || []).entries()) {
        const mimeType = img.mimeType || 'image/png';
        const extension = mimeType.split('/')[1] || 'png';
        const bytes = Buffer.from(img.data, 'base64');
        const blob = new Blob([bytes], { type: mimeType });
        formData.append('image', blob, `image-${index}.${extension}`);
      }
      if (request.gptImageMarkup) {
        formData.append(
          'markup',
          new Blob([Buffer.from(request.gptImageMarkup.data, 'base64')], { type: 'image/png' }),
          'markup.png',
        );
      }

      return {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: formData,
      };
    }

    const payload = {
      prompt,
      model: request.model,
      ...(stream ? { stream: true, ...(partialImages > 0 ? { partial_images: partialImages } : {}) } : {}),
      ...(resolvedSize ? { size: resolvedSize } : {}),
      ...(advancedParams ? {
        quality: advancedParams.quality,
        background: advancedParams.background,
        output_format: request.gptImageOutputFormat || 'png',
      } : {}),
      ...(!antigravityGemini && !nativeOutput && !request.omitResponseFormat ? { response_format: 'url' } : {}),
      ...(antigravityGemini ? {
        ...(resolvedSize ? { aspect_ratio: resolvedSize } : {}),
        ...(antigravityQuality ? { quality: antigravityQuality } : {}),
        ...(antigravityImageSize ? { imageSize: antigravityImageSize, image_size: antigravityImageSize } : {}),
        ...(!request.omitResponseFormat ? { response_format: 'b64_json' } : {}),
      } : {}),
      ...(nativeOutput ? { n: 1, stream: false } : {}),
      ...(request.gptImageOutputFormat === 'gif' ? {
        frame_count: request.gifFrameCount ?? 9,
        frame_duration_ms: request.gifFrameDurationMs ?? 200,
      } : {}),
      ...(request.images?.length > 0
        ? { image: request.images.map(img => `data:${img.mimeType};base64,${img.data}`) }
        : {}),
    };

    return {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    };
  }

  async sendOnce(apiKey, request, resolvedSize, baseUrl, options = {}) {
    const endpoint = request.mode === 'image-to-image' ? '/v1/images/edits' : '/v1/images/generations';
    const response = await this.fetchWithTimeout(
      `${baseUrl}${endpoint}`,
      this.createRequestInit(apiKey, request, resolvedSize, options),
    );
    try {
      return await this.parseOpenAiImageResponse(response, extractChatImagePayload);
    } catch (error) {
      throw this.withImageErrorContext(error, '生成请求', response);
    }
  }

  async generate(apiKey, request, options = {}) {
    const baseUrl = options.baseUrl;
    const resolvedSize = this.resolveSize(request);
    const antigravityGemini = isAntigravityGeminiImageModel(request.model);
    const nativeOutput = request.gptImageOutputFormat === 'svg' || request.gptImageOutputFormat === 'gif';
    if (!this.streamEnabled || antigravityGemini || nativeOutput) {
      return this.sendOnce(apiKey, request, resolvedSize, baseUrl);
    }

    try {
      return await this.sendOnce(apiKey, request, resolvedSize, baseUrl, {
        stream: true,
        partialImages: this.partialImages,
      });
    } catch (error) {
      if (!this.isStreamUnsupportedError(error)) throw error;
      console.warn('[image-stream] 上游不支持图片流式参数，回退非流式请求');
      return this.sendOnce(apiKey, request, resolvedSize, baseUrl);
    }
  }
}

module.exports = {
  OpenAiImageProvider,
  isAntigravityGeminiImageModel,
};
