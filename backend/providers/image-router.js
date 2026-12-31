const { GoogleGeminiProvider } = require('./google-gemini-provider');
const { Banana3Provider } = require('./banana3-provider');
const { OpenAiImageProvider } = require('./openai-image-provider');
const { MiniMaxH3ImageProvider } = require('./minimax-h3-image-provider');
const { ImagineArtImageProvider } = require('./imagineart-image-provider');
const { GrokImageProvider } = require('./grok-image-provider');
const { DoubaoImageProvider } = require('./doubao-provider');
const { AlibabaDashScopeProvider } = require('./alibaba-dashscope-provider');

/**
 * 开源版图像协议路由器：按前端 protocol 与具体模型分派到独立 Provider 类。
 */
function createImageRouter(deps) {
  const google = new GoogleGeminiProvider(deps);
  const banana3 = new Banana3Provider(deps);
  const openai = new OpenAiImageProvider(deps);
  const minimax = new MiniMaxH3ImageProvider(deps);
  const imagineart = new ImagineArtImageProvider(deps);
  const grok = new GrokImageProvider(deps);
  const doubao = new DoubaoImageProvider(deps);
  const dashscope = new AlibabaDashScopeProvider(deps);

  function resolveProvider(request = {}) {
    switch (request.protocol) {
      case 'openai':
        if (MiniMaxH3ImageProvider.matches(request.model)) return minimax;
        return ImagineArtImageProvider.matches(request.model) ? imagineart : openai;
      case 'grok':
        return grok;
      case 'doubao':
        return doubao;
      case 'alibaba-dashscope':
        return dashscope;
      default:
        return Banana3Provider.matches(request.model) ? banana3 : google;
    }
  }

  return {
    google,
    banana3,
    openai,
    imagineart,
    grok,
    doubao,
    dashscope,
    resolveProvider,
    generate(apiKey, request, options = {}) {
      return resolveProvider(request).generate(apiKey, request, options);
    },
  };
}

module.exports = { createImageRouter };
