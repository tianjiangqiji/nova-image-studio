import { describe, expect, it } from 'vitest';
import {
  applySvgFrameVisibility,
  closePartialSvg,
  countSvgFrames,
  extractSvg,
  extractSvgFromPartialJson,
  liveSvgFromArgs,
  patchSvgText,
  svgPreviewDataUrl,
  svgWithLineNumbers,
  validateSvg,
} from '../svg-doc';
import type { DrawCanvasSpec } from '../types';

const CANVAS: DrawCanvasSpec = { width: 64, height: 64 };
const GOOD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64"><circle cx="32" cy="32" r="20" fill="#fff"/></svg>';

describe('extractSvg', () => {
  it('从代码围栏里提取', () => {
    const text = '好的：\n\n```svg\n' + GOOD + '\n```\n完成';
    expect(extractSvg(text)).toBe(GOOD);
  });

  it('从闲聊中提取并忽略前后文字', () => {
    expect(extractSvg('看看 ' + GOOD + ' 这样')).toBe(GOOD);
  });

  it('没有 svg 返回 null', () => {
    expect(extractSvg('这里什么都没有')).toBeNull();
    expect(extractSvg('')).toBeNull();
  });

  it('只有开标签时返回 null', () => {
    expect(extractSvg('<svg viewBox="0 0 64 64">')).toBeNull();
  });
});

describe('validateSvg', () => {
  it('规范 SVG 通过', () => {
    const report = validateSvg(GOOD, CANVAS);
    expect(report.ok).toBe(true);
    expect(report.viewBox).toBe('0 0 64 64');
    expect(report.elements).toBeGreaterThan(1);
    expect(report.bytes).toBeGreaterThan(0);
  });

  it('viewBox 与画布不一致报错', () => {
    const svg = GOOD.replace('viewBox="0 0 64 64"', 'viewBox="0 0 100 100"');
    const report = validateSvg(svg, CANVAS);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.level === 'error' && issue.message.includes('viewBox'))).toBe(true);
  });

  it('尺寸不一致报错', () => {
    const svg = GOOD.replace('width="64" height="64"', 'width="128" height="128"');
    const report = validateSvg(svg, CANVAS);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.message.includes('尺寸'))).toBe(true);
  });

  it('拒绝 script / foreignObject / 事件属性', () => {
    expect(validateSvg(GOOD.replace('</svg>', '<script>alert(1)</script></svg>'), CANVAS).ok).toBe(false);
    expect(validateSvg(GOOD.replace('</svg>', '<foreignObject/></svg>'), CANVAS).ok).toBe(false);
    expect(validateSvg(GOOD.replace('<circle', '<circle onload="x"'), CANVAS).ok).toBe(false);
    expect(validateSvg(GOOD.replace('#fff', 'javascript:alert(1)'), CANVAS).ok).toBe(false);
  });

  it('未闭合给 error', () => {
    const report = validateSvg(GOOD.replace('</svg>', ''), CANVAS);
    expect(report.ok).toBe(false);
    expect(report.issues.some((issue) => issue.message.includes('结束标签'))).toBe(true);
  });

  it('拒绝外部资源', () => {
    const svg = GOOD.replace('</svg>', '<image href="https://example.com/a.png" width="8" height="8"/></svg>');
    const report = validateSvg(svg, CANVAS);
    expect(report.ok).toBe(false);
  });

  it('保留 CSS 和 SMIL 动画', () => {
    const svg = GOOD.replace('</svg>', '<style>@keyframes spin { to { opacity: 0 } }</style><animate attributeName="opacity" values="0;1" dur="1s"/></svg>');
    expect(validateSvg(svg, CANVAS).ok).toBe(true);
  });

  it.each(['url(#paint)', 'url( #paint )', 'url("#paint")', "url( '#paint' )"])('允许本地 CSS 引用 %s', (reference) => {
    const svg = GOOD.replace('</svg>', `<style>circle { fill: ${reference}; }</style><rect style='fill: ${reference.replaceAll("'", '&apos;')}'/></svg>`);
    expect(validateSvg(svg, CANVAS).ok).toBe(true);
  });

  it('拒绝动画修改带命名空间的引用目标', () => {
    const svg = GOOD.replace('</svg>', '<animate attributeName="xlink:href" values="#first;#second" dur="1s"/></svg>');
    expect(validateSvg(svg, CANVAS).ok).toBe(false);
  });
});

describe('patchSvgText', () => {
  it('唯一命中时替换', () => {
    const result = patchSvgText(GOOD, 'r="20"', 'r="28"');
    expect(result.ok).toBe(true);
    expect(result.svg).toContain('r="28"');
  });

  it('未命中时报错', () => {
    const result = patchSvgText(GOOD, 'r="99"', 'r="28"');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('没有找到');
    expect(result.svg).toBe(GOOD);
  });

  it('多处命中时报错', () => {
    const svg = '<svg><rect x="1" width="2"/><rect x="1" width="3"/></svg>';
    const result = patchSvgText(svg, 'x="1"', 'x="5"');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('多处');
  });
});

describe('多帧与源码视图', () => {
  const frames = '<svg viewBox="0 0 64 64"><g data-frame="0"><rect width="4" height="4"/></g><g data-frame="1"><rect width="5" height="5"/></g></svg>';

  it('统计帧数', () => {
    expect(countSvgFrames(frames)).toBe(2);
    expect(countSvgFrames(GOOD)).toBe(0);
  });

  it('逐帧播放时隐藏其它帧', () => {
    const active = applySvgFrameVisibility(frames, 1);
    expect(active).toContain('data-frame="0" style="display:none"');
    expect(active).toContain('data-frame="1">');
    expect(applySvgFrameVisibility(GOOD, 0)).toBe(GOOD);
  });

  it('带行号输出并支持分页', () => {
    const mosaic = ['<svg>', '  <g>', '    <rect/>', '  </g>', '</svg>'].join('\n');
    const first = svgWithLineNumbers(mosaic, 1, 2);
    expect(first.total).toBe(5);
    expect(first.end).toBe(2);
    expect(first.truncated).toBe(true);
    expect(first.text).toBe('1| <svg>\n2|   <g>');
    const tail = svgWithLineNumbers(mosaic, 4, 10);
    expect(tail.end).toBe(5);
    expect(tail.truncated).toBe(false);
  });
});

describe('svgPreviewDataUrl', () => {
  it('去掉脚本后编码为 data URI', () => {
    const url = svgPreviewDataUrl(GOOD.replace('</svg>', '<script>alert(1)</script></svg>'));
    expect(url.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(url)).not.toContain('<script');
  });
});
describe('流式预览', () => {
  it('从未写完的参数 JSON 里抠出 svg 文本', () => {
    const json = '{"svg":"<svg xmlns=\\"http://www.w3.org/2000/svg\\" viewBox=\\"0 0 8 8\\"><circle';
    expect(extractSvgFromPartialJson(json)).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><circle');
  });

  it('补全未闭合的标签，丢弃半截标签', () => {
    expect(closePartialSvg('<svg><g><rect /></g>')).toBe('<svg><g><rect /></g></svg>');
    expect(closePartialSvg('<svg><circle cx="1')).toBe('<svg></svg>');
  });

  it('组合成可直接渲染的 SVG', () => {
    const json = '{"svg":"<svg viewBox=\\"0 0 8 8\\"><g><text>当前</text>';
    const svg = liveSvgFromArgs(json);
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('当前');
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(liveSvgFromArgs('{"svg":"not svg"}')).toBe('');
  });
});
