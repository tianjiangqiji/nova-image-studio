const { isSvgText } = require('../image-output');
const {
  GoogleGeminiProvider,
  GEMINI_NATIVE_ASPECT_RATIOS,
} = require('./google-gemini-provider');

const BANANA3_IMAGE_SIZES = new Set(['1K', '2K', '4K', '8K']);
const BANANA3_UPSCALE_SIZES = new Set(['2K', '4K', '8K']);
const BANANA3_THINKING_LEVELS = {
  low: 'MINIMAL',
  medium: 'MEDIUM',
  high: 'HIGH',
};
const BANANA3_FEATURES = new Set(['standard', 'transparent', 'upscale', 'multi-layer']);

const TRANSPARENT_PROMPT_CUE = '请生成真正 Alpha 透明背景图（RGBA PNG），主体边缘干净利落、无白边与杂色底纹。';
const MULTI_LAYER_PROMPT_PREFIX = '将画面按 Z 轴从底到顶拆解为 3–6 张同画布尺寸、像素坐标严格 1:1 对齐的独立图层依次输出：(1) 第 0 层为移除所有前景主体并智能补全后的干净完整背景底图；(2) 第 1..N 层为各前景主体与文字装饰元素各自独立置于纯透明 RGBA 背景上的图层，严格保持原始精确像素坐标。';

/**
 * Banana 3 专属协议类（Google Gemini / Interactions 原生路由）。
 */
class Banana3Provider extends GoogleGeminiProvider {
  static matches(model) {
    return /^(?:gemini-)?nano-banana-3(?:-c|-tokens)?$/i.test(String(model || '').trim());
  }

  static normalizeFeature(feature) {
    if (!feature) return 'standard';
    if (!BANANA3_FEATURES.has(feature)) {
      throw new Error('Banana 3 特性模式无效');
    }
    return feature;
  }

  resolveThinkingLevel(quality) {
    return BANANA3_THINKING_LEVELS[quality];
  }

  resolveBackground(request = {}, feature = 'standard') {
    if (feature === 'transparent' || request.gptImageBackground === 'transparent') return 'TRANSPARENT';
    if (request.gptImageBackground === 'opaque') return 'OPAQUE';
    return undefined;
  }

  resolveImageSize(outputSize, fallback = '1K', allowed = BANANA3_IMAGE_SIZES) {
    const normalized = String(outputSize || '').trim().toUpperCase();
    return allowed.has(normalized) ? normalized : fallback;
  }

  resolveBanana3AspectRatio(request = {}) {
    const rawRatio = String(request.aspectRatio || '').trim();
    if (GEMINI_NATIVE_ASPECT_RATIOS.has(rawRatio)) return rawRatio;
    if (rawRatio === 'auto' || !rawRatio) {
      return this.inferAspectRatioFromPrompt(request.prompt);
    }
    return undefined;
  }

  buildPromptForFeature(prompt, feature) {
    const trimmed = String(prompt || '').trim();
    if (feature === 'multi-layer') {
      if (/Z\s*轴|z-order|独立.*图层|full-canvas registered layers/i.test(trimmed)) return trimmed;
      return trimmed ? `${MULTI_LAYER_PROMPT_PREFIX}\n\n${trimmed}` : MULTI_LAYER_PROMPT_PREFIX;
    }
    if (feature === 'transparent') {
      if (!trimmed) return TRANSPARENT_PROMPT_CUE;
      if (/透明背景|transparent background|alpha 透明|RGBA/i.test(trimmed)) return trimmed;
      return `${trimmed}\n\n${TRANSPARENT_PROMPT_CUE}`;
    }
    return trimmed;
  }

  extractContentItem(item, seenUrls, svgResults, otherResults) {
    if (!item || typeof item !== 'object') return;
    const mime = String(item.mime_type || item.mimeType || '').toLowerCase();
    const url = item.url || item.uri || item.file_uri || item.fileUri;
    const isSvg = mime.includes('svg') || (typeof url === 'string' && /\.svg(?:$|\?)/i.test(url));

    if (typeof url === 'string' && url.trim()) {
      const clean = url.trim();
      if (!seenUrls.has(clean)) {
        seenUrls.add(clean);
        const value = `URL:${clean}`;
        if (isSvg) svgResults.push(value);
        else otherResults.push(value);
      }
      return;
    }

    const rawData = item.data;
    if (typeof rawData === 'string' && rawData.length > 0) {
      const value = mime ? `data:${mime};base64,${rawData}` : rawData;
      if (isSvg || isSvgText(rawData)) svgResults.push(value);
      else otherResults.push(value);
      return;
    }

    if (typeof item.text === 'string' && item.text.trim()) {
      const svg = item.text.match(/<svg\b[\s\S]*?<\/svg\s*>/i)?.[0];
      if (svg) svgResults.push(svg);
    }
  }

  extractInteractionsPayloads(data) {
    const seenUrls = new Set();
    const svgResults = [];
    const otherResults = [];

    if (Array.isArray(data?.steps)) {
      for (const step of data.steps) {
        const blocks = Array.isArray(step?.content) ? step.content : [];
        for (const item of blocks) {
          this.extractContentItem(item, seenUrls, svgResults, otherResults);
        }
      }
    }
    if (Array.isArray(data?.outputs)) {
      for (const item of data.outputs) {
        this.extractContentItem(item, seenUrls, svgResults, otherResults);
      }
    }

    if (svgResults.length > 0) return svgResults.length === 1 ? svgResults[0] : svgResults;
    if (otherResults.length > 0) return otherResults.length === 1 ? otherResults[0] : otherResults;
    if (Array.isArray(data?.candidates)) return this.extractGeminiPayloads(data);

    throw new Error('Interactions SVG 响应中无有效图层数据');
  }

  async generateSvgLayering(apiKey, request, baseUrl) {
    const images = Array.isArray(request.images) ? request.images : [];
    const aspectRatio = this.resolveBanana3AspectRatio(request);
    const imageSize = this.resolveImageSize(request.outputSize, '2K', BANANA3_IMAGE_SIZES);
    const thinkingLevel = this.resolveThinkingLevel(request.gptImageQuality);
    const background = this.resolveBackground(request, 'standard');
    const input = images.length > 0
      ? [
          { type: 'text', text: request.prompt },
          ...images.map(img => ({
            type: 'image',
            data: img.data,
            mime_type: img.mimeType || 'image/png',
          })),
        ]
      : request.prompt;

    const payload = {
      model: request.model,
      input,
      response_modalities: ['text', 'image'],
      generation_config: {
        image_config: {
          task: 'SVG_LAYERING',
          ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
          ...(imageSize ? { image_size: imageSize } : {}),
          ...(background ? { background } : {}),
        },
        ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
      },
      response_format: {
        type: 'image',
        mime_type: 'image/svg+xml',
        ...(aspectRatio ? { aspect_ratio: aspectRatio } : {}),
        ...(imageSize ? { image_size: imageSize } : {}),
        ...(background ? { background: background.toLowerCase() } : {}),
      },
    };

    const response = await this.fetchWithTimeout(`${baseUrl}/v1beta/interactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    const data = await this.parseGeminiJsonResponse(response);
    try {
      return this.extractInteractionsPayloads(data);
    } catch (error) {
      throw this.withImageErrorContext(error, 'SVG 分层请求', response);
    }
  }

  async generate(apiKey, request, options = {}) {
    const baseUrl = options.baseUrl;
    if (request.gptImageOutputFormat === 'svg') {
      return this.generateSvgLayering(apiKey, request, baseUrl);
    }

    const feature = Banana3Provider.normalizeFeature(request.banana3Feature);
    const thinkingLevel = this.resolveThinkingLevel(request.gptImageQuality);
    const images = Array.isArray(request.images) ? request.images : [];

    // 无损构图直超分：严禁传任何 text part 与 aspectRatio
    if (feature === 'upscale') {
      if (images.length === 0) {
        throw new Error('Banana 3 无损超分模式至少需要 1 张参考图');
      }
      const imageSize = this.resolveImageSize(request.outputSize, '4K', BANANA3_UPSCALE_SIZES);
      const imageParts = images.map(img => ({
        inlineData: { data: img.data, mimeType: img.mimeType || 'image/png' },
      }));
      const generationConfig = {
        responseModalities: this.getResponseModalities(baseUrl),
        imageConfig: { task: 'UPSCALE', imageSize },
        ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
      };
      const response = await this.fetchWithTimeout(
        `${baseUrl}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: imageParts }],
            generationConfig,
          }),
        },
      );
      const data = await this.parseGeminiJsonResponse(response);
      try {
        return this.extractGeminiPayloads(data);
      } catch (error) {
        throw this.withImageErrorContext(error, '无损超分请求', response);
      }
    }

    const prompt = this.buildPromptForFeature(request.prompt, feature);
    const aspectRatio = this.resolveBanana3AspectRatio({ ...request, prompt });
    const imageSize = this.resolveImageSize(request.outputSize, '1K', BANANA3_IMAGE_SIZES);
    const background = this.resolveBackground(request, feature);
    const imageConfig = {
      imageSize,
      ...(aspectRatio ? { aspectRatio } : {}),
      ...(background ? { background } : {}),
    };

    const generationConfig = {
      ...(typeof request.temperature === 'number' ? { temperature: request.temperature } : {}),
      responseModalities: this.getResponseModalities(baseUrl),
      ...(feature === 'multi-layer' ? { responseFormat: { image: { mimeType: 'IMAGE_PNG' } } } : {}),
      imageConfig,
      ...(thinkingLevel ? { thinkingConfig: { thinkingLevel } } : {}),
    };

    const parts = this.buildParts({ ...request, prompt });
    const response = await this.fetchWithTimeout(
      `${baseUrl}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts }],
          generationConfig,
        }),
      },
    );

    const data = await this.parseGeminiJsonResponse(response);
    try {
      return this.extractGeminiPayloads(data);
    } catch (error) {
      throw this.withImageErrorContext(error, '生成请求', response);
    }
  }
}

module.exports = {
  Banana3Provider,
  BANANA3_IMAGE_SIZES,
  BANANA3_UPSCALE_SIZES,
  BANANA3_THINKING_LEVELS,
  BANANA3_FEATURES,
};
