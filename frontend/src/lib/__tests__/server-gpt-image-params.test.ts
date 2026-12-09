import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, expect, it } from 'vitest';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const serverSource = fs.readFileSync(
  path.resolve(testDir, '../../../../backend/server.js'),
  'utf8',
);
const openaiProviderSource = fs.readFileSync(
  path.resolve(testDir, '../../../../backend/providers/openai-image-provider.js'),
  'utf8',
);
const combinedOpenAiSource = `${serverSource}\n${openaiProviderSource}`;

describe('backend GPT Image advanced params forwarding', () => {
  it('does not contain legacy GPT Image SKU gating or token suffix logic', () => {
    expect(combinedOpenAiSource).not.toContain('gpt-image-2-fast');
    expect(combinedOpenAiSource).not.toContain('gpt-image-2-plus');
    expect(combinedOpenAiSource).not.toContain('gpt-image-2-pro');
    expect(combinedOpenAiSource).not.toContain('TOKEN_SUFFIX');
    expect(combinedOpenAiSource).not.toContain('supportsGptImageAdvancedParams(');
  });

  it('forwards quality/background/output_format without style in multipart edits', () => {
    expect(openaiProviderSource).toContain("formData.append('quality', advancedParams.quality)");
    expect(openaiProviderSource).toContain("formData.append('background', advancedParams.background)");
    expect(openaiProviderSource).toContain("formData.append('output_format', 'png')");
    expect(openaiProviderSource).not.toContain("formData.append('style'");
  });

  it('forwards quality/background/output_format without style in JSON generations', () => {
    expect(openaiProviderSource).toContain('quality: advancedParams.quality');
    expect(openaiProviderSource).toContain('background: advancedParams.background');
    expect(openaiProviderSource).toContain("output_format: request.gptImageOutputFormat || 'png'");
    expect(openaiProviderSource).not.toContain('style: advancedParams.style');
  });

  it('routes OpenAI image endpoint by mode rather than legacy model names', () => {
    expect(openaiProviderSource).toContain("request.mode === 'image-to-image'");
    expect(openaiProviderSource).toContain('/v1/images/edits');
    expect(openaiProviderSource).toContain('/v1/images/generations');
  });

  it('resolves and forwards size for OpenAI image requests', () => {
    expect(serverSource).toContain('function resolveGptImageRequestSize(request)');
    expect(serverSource).toContain('const customSize = normalizeCustomImageSize(request.customSize, 4096)');
    expect(serverSource).toContain('return getSupportedGptImageSize(request.model, request.outputSize, request.aspectRatio)');
    expect(serverSource).toContain('resolveGptSize: resolveGptImageRequestSize');
    expect(openaiProviderSource).toContain('const resolvedSize = this.resolveSize(request);');
    expect(openaiProviderSource).toContain('return this.sendOnce(apiKey, request, resolvedSize, baseUrl);');
  });
});
