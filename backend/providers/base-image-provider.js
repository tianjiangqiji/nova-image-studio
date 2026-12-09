const { decodeImagePayload, isSvgText } = require('../image-output');

const IMAGE_STREAM_UNSUPPORTED_PATTERN = /(?:(?:stream|partial_images).*(?:unsupported|not supported|unknown|unrecognized|invalid)|(?:unsupported|not supported|unknown|unrecognized|invalid).*(?:stream|partial_images)|(?:stream|partial_images).*(?:不支持|未知|无效)|(?:不支持|未知|无效).*(?:stream|partial_images))/i;

/**
 * 图像模型协议基类：封装 JSON/HTML/SSE/二进制响应解析与 URL/Base64 产物归一化。
 */
class BaseImageProvider {
  constructor({ fetchWithTimeout, withImageErrorContext } = {}) {
    this.fetchWithTimeout = fetchWithTimeout || ((url, init) => fetch(url, init));
    this.withImageErrorContext = withImageErrorContext || ((error) => error);
  }

  parseJsonSafely(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  isLikelyHtmlResponse(text) {
    const trimmed = String(text || '').trim().toLowerCase();
    return trimmed.startsWith('<!doctype html')
      || trimmed.startsWith('<html')
      || trimmed.startsWith('<head')
      || trimmed.startsWith('<body');
  }

  summarizeUnexpectedResponse(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return '';
    if (this.isLikelyHtmlResponse(trimmed)) {
      return '上游返回了 HTML 页面而不是 JSON。通常是 baseUrl 配置错误、请求被站点网关拦截，或该地址并非兼容的图片 API。';
    }
    return trimmed.length > 200 ? `${trimmed.slice(0, 200)}…` : trimmed;
  }

  getMessageFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return '';
    if (typeof payload.message === 'string' && payload.message.trim()) return payload.message.trim();

    const error = payload.error;
    if (typeof error === 'string' && error.trim()) return error.trim();
    if (error && typeof error === 'object') {
      if (typeof error.message === 'string' && error.message.trim()) return error.message.trim();
      if (typeof error.code === 'string' && error.code.trim()) return error.code.trim();
    }

    return '';
  }

  getErrorMessageFromPayload(payload) {
    if (!payload || typeof payload !== 'object') return '';
    if (payload.error) return this.getMessageFromPayload(payload);

    const type = typeof payload.type === 'string' ? payload.type.toLowerCase() : '';
    if (type === 'error' || type === 'upstream_error') return this.getMessageFromPayload(payload);

    if (typeof payload.code === 'string' && payload.code.trim()) {
      return this.getMessageFromPayload(payload);
    }

    return '';
  }

  getUpstreamErrorText(text, status) {
    const trimmed = String(text || '').trim();
    const data = this.parseJsonSafely(trimmed);
    const message = this.getErrorMessageFromPayload(data) || this.getMessageFromPayload(data);
    if (message) return message;

    const lower = trimmed.toLowerCase();
    const looksLikeGatewayHtml = this.isLikelyHtmlResponse(trimmed) && (
      Number(status) === 504
      || Number(status) === 502
      || Number(status) === 503
      || lower.includes('gateway time-out')
      || lower.includes('gateway timeout')
      || lower.includes('openresty')
    );
    if (looksLikeGatewayHtml) {
      return '上游网关超时。这是 endpoint 反向代理超时，不是本地请求超时；请更换 endpoint 或稍后重试。';
    }
    if (this.isLikelyHtmlResponse(trimmed)) {
      return '上游返回了 HTML 页面而不是 JSON。通常是 baseUrl 配置错误、请求被站点网关拦截，或该地址并非兼容的图片 API。';
    }

    return trimmed.length > 500 ? `${trimmed.slice(0, 500)}…` : trimmed;
  }

  normalizeImagePayloadValue(imageData) {
    if (!imageData || typeof imageData !== 'string') return undefined;
    const trimmed = imageData.trim();
    if (!trimmed) return undefined;
    if (/^https?:\/\//i.test(trimmed)) return `URL:${trimmed}`;
    if (trimmed.startsWith('data:image')) return trimmed;
    if (isSvgText(trimmed)) return trimmed;
    return trimmed;
  }

  collectImagePayloadValues(data, extractChatImagePayload, depth = 0) {
    if (!data || depth > 3) return [];
    if (Array.isArray(data)) {
      for (const item of data) {
        const nested = this.collectImagePayloadValues(item, extractChatImagePayload, depth + 1);
        if (nested.length > 0) return nested;
      }
      return [];
    }
    if (typeof data !== 'object') return [];

    if (Array.isArray(data.data)) {
      const items = data.data
        .filter(item => item && typeof item === 'object')
        .map(item => item.b64_json || item.url || item.image_url || item.svg)
        .filter(Boolean);
      if (items.length > 0) return items;
    }

    const single = data.b64_json || data.url || data.image_url || data.svg;
    if (single) return [single];

    if (typeof extractChatImagePayload === 'function') {
      const chatImage = extractChatImagePayload(data);
      if (chatImage) return [chatImage];
    }

    for (const key of ['result', 'response', 'output']) {
      const nested = this.collectImagePayloadValues(data[key], extractChatImagePayload, depth + 1);
      if (nested.length > 0) return nested;
    }
    return [];
  }

  extractOpenAiImagePayloads(data, extractChatImagePayload) {
    const normalized = this.collectImagePayloadValues(data, extractChatImagePayload)
      .map(value => this.normalizeImagePayloadValue(value))
      .filter(Boolean);
    if (normalized.length === 0) throw new Error('响应中无图片数据');
    return normalized.length === 1 ? normalized[0] : normalized;
  }

  parseImageEventStream(text) {
    const payloads = [];
    let dataLines = [];

    const flush = () => {
      if (dataLines.length === 0) return;
      const raw = dataLines.join('\n').trim();
      dataLines = [];
      if (!raw || raw === '[DONE]') return;
      const parsed = this.parseJsonSafely(raw);
      if (parsed) payloads.push(parsed);
    };

    for (const rawLine of String(text || '').split(/\r?\n/)) {
      const line = rawLine.trimEnd();
      if (line === '') {
        flush();
        continue;
      }
      if (line.startsWith(':')) continue;
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart());
      }
    }
    flush();

    return payloads;
  }

  isPartialImageEvent(payload) {
    const type = typeof payload?.type === 'string' ? payload.type.toLowerCase() : '';
    return type.includes('partial');
  }

  extractImagePayloadFromEventStream(text, extractChatImagePayload) {
    const payloads = this.parseImageEventStream(text);
    const errorMessage = payloads.map(p => this.getErrorMessageFromPayload(p)).find(Boolean);

    for (const payload of [...payloads].reverse()) {
      if (this.isPartialImageEvent(payload)) continue;
      try {
        return this.extractOpenAiImagePayloads(payload, extractChatImagePayload);
      } catch {
        // Keep scanning earlier events.
      }
    }

    if (errorMessage) throw new Error(errorMessage);
    throw new Error('响应中无图片数据');
  }

  isStreamUnsupportedError(error) {
    const message = error instanceof Error ? error.message : String(error);
    return IMAGE_STREAM_UNSUPPORTED_PATTERN.test(message);
  }

  async parseOpenAiImageResponse(response, extractChatImagePayload) {
    const contentType = String(response.headers.get('content-type') || '').toLowerCase();
    if (response.ok && contentType.startsWith('image/') && !contentType.includes('svg')) {
      return `data:${contentType.split(';')[0]};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
    }

    const responseText = await response.text();
    if (!response.ok) {
      const errorText = this.getUpstreamErrorText(responseText, response.status);
      throw new Error(`API 请求失败: ${response.status}${errorText ? ` ${errorText}` : ''}`);
    }

    if (contentType.includes('text/event-stream')) {
      return this.extractImagePayloadFromEventStream(responseText, extractChatImagePayload);
    }

    if (contentType.includes('image/svg+xml') || isSvgText(responseText)) {
      const { bytes } = decodeImagePayload(responseText);
      return bytes.toString('utf8');
    }

    if (this.isLikelyHtmlResponse(responseText)) {
      throw new Error('上游返回了 HTML 页面而不是 JSON。通常是 baseUrl 配置错误、请求被站点网关拦截，或该地址并非兼容的图片 API。');
    }

    const data = this.parseJsonSafely(responseText);
    if (!data) {
      const summary = this.summarizeUnexpectedResponse(responseText);
      throw new Error(summary ? `响应 JSON 格式无效: ${summary}` : '响应 JSON 格式无效');
    }

    const errorMessage = this.getErrorMessageFromPayload(data);
    if (errorMessage) throw new Error(errorMessage);

    return this.extractOpenAiImagePayloads(data, extractChatImagePayload);
  }
}

module.exports = {
  BaseImageProvider,
  IMAGE_STREAM_UNSUPPORTED_PATTERN,
};
