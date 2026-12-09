const { BaseImageProvider } = require('./base-image-provider');
const {
  DEFAULT_DASHSCOPE_BASE_URL,
  buildDashScopeImageUrl,
  buildDashScopeImagePayload,
  extractDashScopeImageUrl,
} = require('../alibaba-dashscope');

/**
 * 阿里云百炼 DashScope 图片协议调用器（返回原生临时结果 URL）。
 */
class AlibabaDashScopeProvider extends BaseImageProvider {
  constructor(options = {}) {
    super(options);
    this.resolveBaseSize = options.resolveBaseSize || (() => undefined);
  }

  async generate(apiKey, request, options = {}) {
    const baseUrl = options.baseUrl || DEFAULT_DASHSCOPE_BASE_URL;
    const url = buildDashScopeImageUrl(baseUrl);
    const size = this.resolveBaseSize(request);
    const payload = buildDashScopeImagePayload(request, size);
    const response = await this.fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const text = await response.text();
      throw this.withImageErrorContext(
        new Error(this.getErrorMessageFromPayload(this.parseJsonSafely(text)) || `HTTP ${response.status}: ${text.slice(0, 200)}`),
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

    const errorMessage = this.getErrorMessageFromPayload(data);
    if (errorMessage) {
      throw this.withImageErrorContext(new Error(errorMessage), '生成请求', response);
    }

    const imageUrl = extractDashScopeImageUrl(data);
    if (!imageUrl) {
      throw this.withImageErrorContext(new Error('响应中无图片 URL'), '生成请求', response);
    }
    return `URL:${imageUrl}`;
  }
}

module.exports = { AlibabaDashScopeProvider };
