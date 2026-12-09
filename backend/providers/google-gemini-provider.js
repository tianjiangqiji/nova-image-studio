const { BaseImageProvider } = require('./base-image-provider');

const GEMINI_NATIVE_IMAGE_SIZES = new Set(['1K', '2K', '4K']);
const GEMINI_NATIVE_ASPECT_RATIOS = new Set([
  '1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9',
  '1:4', '1:8', '4:1', '8:1',
]);

/**
 * 标准 Google Gemini / Banana (1 ~ 2.1) 协议调用器。
 * 默认走 responseModalities: ['TEXT'] 以获取 R2/CDN URL；仅官方 generativelanguage.googleapis.com 自动切 ['IMAGE']。
 */
class GoogleGeminiProvider extends BaseImageProvider {
  static isOfficialGoogleHost(baseUrl) {
    try {
      return new URL(String(baseUrl || '')).hostname.toLowerCase() === 'generativelanguage.googleapis.com';
    } catch {
      return false;
    }
  }

  getResponseModalities(baseUrl) {
    return GoogleGeminiProvider.isOfficialGoogleHost(baseUrl) ? ['IMAGE'] : ['TEXT'];
  }

  inferAspectRatioFromPrompt(prompt) {
    const text = String(prompt || '');
    const match = text.match(/(\d{1,2})\s*[:：]\s*(\d{1,2})/);
    if (match) {
      const ratio = `${Number(match[1])}:${Number(match[2])}`;
      if (GEMINI_NATIVE_ASPECT_RATIOS.has(ratio)) return ratio;
    }
    if (/淘宝主图|天猫主图/.test(text)) return '3:4';
    return undefined;
  }

  resolveAspectRatio(request = {}) {
    const rawRatio = String(request.aspectRatio || '').trim();
    if (GEMINI_NATIVE_ASPECT_RATIOS.has(rawRatio)) return rawRatio;
    return this.inferAspectRatioFromPrompt(request.prompt) || '1:1';
  }

  buildImageConfig(request = {}) {
    const rawSize = String(request.outputSize || '').trim().toUpperCase();
    const imageSize = GEMINI_NATIVE_IMAGE_SIZES.has(rawSize) ? rawSize : '1K';
    return {
      imageSize,
      aspectRatio: this.resolveAspectRatio(request),
    };
  }

  buildParts(request = {}) {
    const images = Array.isArray(request.images) ? request.images : [];
    const parts = [];
    if (typeof request.prompt === 'string' && request.prompt.length > 0) {
      parts.push({ text: request.prompt });
    }
    for (const img of images) {
      parts.push({
        inlineData: {
          data: img.data,
          mimeType: img.mimeType || 'image/png',
        },
      });
    }
    return parts;
  }

  buildGenerationConfig(request, baseUrl) {
    return {
      ...(typeof request.temperature === 'number' ? { temperature: request.temperature } : {}),
      responseModalities: this.getResponseModalities(baseUrl),
      imageConfig: this.buildImageConfig(request),
    };
  }

  extractUrlsFromText(text) {
    const urls = [];
    for (const match of String(text || '').matchAll(/https?:\/\/[^\s<>"')\]。，；！？、】）》]+/gi)) {
      const cleaned = match[0].replace(/[.,;!?。，；！？、】）》]+$/, '');
      if (cleaned) urls.push(cleaned);
    }
    return urls;
  }

  /**
   * 统一提取 Gemini 响应产物：file_data.file_uri URL / inline_data Base64 / URL text / SVG 源码（支持多图）。
   */
  extractGeminiPayloads(data) {
    const candidates = Array.isArray(data?.candidates) ? data.candidates : [];
    const seenUrls = new Set();
    const results = [];
    const textFallbackUrls = [];
    const svgFallbackTexts = [];

    for (const candidate of candidates) {
      const parts = candidate?.content?.parts;
      if (!Array.isArray(parts)) continue;
      for (const part of parts) {
        const inlineData = part?.inlineData || part?.inline_data;
        const rawInline = inlineData?.data;
        if (typeof rawInline === 'string' && rawInline.length > 0) {
          const mime = inlineData.mimeType || inlineData.mime_type;
          results.push(mime ? `data:${mime};base64,${rawInline}` : rawInline);
          continue;
        }

        const fileData = part?.fileData || part?.file_data;
        const fileUri = fileData?.fileUri || fileData?.file_uri || fileData?.url;
        if (typeof fileUri === 'string' && fileUri.trim()) {
          const clean = fileUri.trim();
          if (!seenUrls.has(clean)) {
            seenUrls.add(clean);
            results.push(`URL:${clean}`);
          }
          continue;
        }

        if (typeof part?.text === 'string' && part.text.trim()) {
          const svg = part.text.match(/<svg\b[\s\S]*?<\/svg\s*>/i)?.[0];
          if (svg) {
            svgFallbackTexts.push(svg);
          } else {
            for (const url of this.extractUrlsFromText(part.text)) {
              if (!seenUrls.has(url)) textFallbackUrls.push(url);
            }
          }
        }
      }
    }

    if (results.length === 0) {
      for (const url of textFallbackUrls) {
        if (!seenUrls.has(url)) {
          seenUrls.add(url);
          results.push(`URL:${url}`);
        }
      }
    }
    if (results.length === 0 && svgFallbackTexts.length > 0) {
      results.push(...svgFallbackTexts);
    }

    if (results.length === 0) {
      const reasons = [
        data?.promptFeedback?.blockReason,
        data?.candidates?.[0]?.finishReason,
      ].filter(reason => typeof reason === 'string' && reason.trim());
      throw new Error(reasons.length ? `响应中无图片数据 (${reasons.join(', ')})` : '响应中无图片数据');
    }

    return results.length === 1 ? results[0] : results;
  }

  async parseGeminiJsonResponse(response) {
    if (!response.ok) {
      const errorText = this.getUpstreamErrorText(await response.text(), response.status);
      throw this.withImageErrorContext(
        new Error(`API 请求失败: ${response.status}${errorText ? ` ${errorText}` : ''}`),
        '生成请求',
        response,
      );
    }

    const responseText = await response.text();
    if (this.isLikelyHtmlResponse(responseText)) {
      throw this.withImageErrorContext(
        new Error('上游返回了 HTML 页面而不是 JSON。通常是 baseUrl 配置错误、请求被站点网关拦截，或该地址并非兼容的图片 API。'),
        '生成请求',
        response,
      );
    }

    const data = this.parseJsonSafely(responseText);
    if (!data) {
      const summary = this.summarizeUnexpectedResponse(responseText);
      throw this.withImageErrorContext(
        new Error(summary ? `响应 JSON 格式无效: ${summary}` : '响应 JSON 格式无效'),
        '生成请求',
        response,
      );
    }
    return data;
  }

  async generate(apiKey, request, options = {}) {
    const baseUrl = options.baseUrl;
    const response = await this.fetchWithTimeout(
      `${baseUrl}/v1beta/models/${encodeURIComponent(request.model)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: this.buildParts(request) }],
          generationConfig: this.buildGenerationConfig(request, baseUrl),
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
  GoogleGeminiProvider,
  GEMINI_NATIVE_IMAGE_SIZES,
  GEMINI_NATIVE_ASPECT_RATIOS,
};
