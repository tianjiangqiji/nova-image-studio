import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  decodeSvgSourceValue,
  getSvgViewBox,
  isLikelySvgMarkup,
  isSvgMimeType,
  loadSvgMarkup,
  sanitizeSvgMarkup,
  scaleSvgViewBox,
  SVG_MAX_SCALE,
  type SvgViewBox,
} from '@/lib/svg-preview';

const SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><rect width="24" height="24" fill="red"/></svg>';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SVG 识别与解码', () => {
  it('识别裸源码、SVG data URL 与被误标成 PNG 的 SVG 文本', () => {
    expect(isLikelySvgMarkup(SVG)).toBe(true);
    expect(isLikelySvgMarkup('<?xml version="1.0"?><!-- c --><svg viewBox="0 0 1 1"/>')).toBe(true);
    expect(isLikelySvgMarkup('<html><svg/></html>')).toBe(false);

    expect(decodeSvgSourceValue(SVG)).toBe(SVG);
    expect(decodeSvgSourceValue(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(SVG)}`)).toBe(SVG);
    // job-store 兜底曾把 SVG 源码原文直接塞进 PNG 壳
    expect(decodeSvgSourceValue(`data:image/png;base64,${SVG}`)).toBe(SVG);
    expect(decodeSvgSourceValue('not an svg')).toBeNull();
  });

  it('识别 SVG 与常见位图 MIME', () => {
    expect(isSvgMimeType('image/svg+xml')).toBe(true);
    expect(isSvgMimeType('IMAGE/SVG+XML;charset=utf-8')).toBe(true);
    expect(isSvgMimeType('image/png')).toBe(false);
    expect(isSvgMimeType(null)).toBe(false);
  });
});

describe('sanitizeSvgMarkup', () => {
  it('保留 viewBox 并让根节点铺满容器，保留内嵌位图', () => {
    const out = sanitizeSvgMarkup(SVG);
    expect(out).toContain('viewBox="0 0 24 24"');
    expect(out).toContain('width="100%"');
    expect(out).toContain('height="100%"');
    expect(out).toContain('preserveAspectRatio="xMidYMid meet"');
    expect(out).toContain('<rect');
  });

  it('缺 viewBox 时用 width/height 合成', () => {
    const out = sanitizeSvgMarkup('<svg width="40" height="20"><circle r="4"/></svg>');
    expect(out).toContain('viewBox="0 0 40 20"');
  });

  it('清理脚本、事件、外链与危险 style，保留内嵌 data:image', () => {
    const dirty = [
      '<svg viewBox="0 0 10 10" onload="evil()">',
      '<script>alert(1)</script>',
      '<foreignObject><div/></foreignObject>',
      '<rect onclick="evil()" style="background:url(https://x/y)" width="1" height="1"/>',
      '<use href="https://example.com/x.svg#a"/>',
      '<use href="#local"/>',
      '<image href="data:image/png;base64,AAAA"/>',
      '<a xlink:href="javascript:evil()"/>',
      '</svg>',
    ].join('');
    const out = sanitizeSvgMarkup(dirty);
    expect(out.toLowerCase()).not.toContain('<script');
    expect(out.toLowerCase()).not.toContain('foreignobject');
    expect(out.toLowerCase()).not.toContain('onclick=');
    expect(out.toLowerCase()).not.toContain('onload=');
    expect(out).not.toContain('https://example.com');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('background:url');
    expect(out).toContain('href="#local"');
    expect(out).toContain('data:image/png;base64,AAAA');
  });

  it('非 SVG 输入抛错，交给 viewer 回退位图分支', () => {
    expect(() => sanitizeSvgMarkup('<div/>')).toThrow(/不是有效的 SVG 源码/);
  });
});

describe('viewBox 缩放（无损放大的核心）', () => {
  it('读取 viewBox', () => {
    expect(getSvgViewBox(SVG)).toEqual({ x: 0, y: 0, width: 24, height: 24 } satisfies SvgViewBox);
    expect(getSvgViewBox('<svg width="10" height="10"/>')).toBeNull();
  });

  it('scale 只改坐标范围而不改元素尺寸，最大倍率 40', () => {
    const box: SvgViewBox = { x: 0, y: 0, width: 100, height: 50 };
    expect(scaleSvgViewBox(box, 1)).toBe('0 0 100 50');
    expect(scaleSvgViewBox(box, 2)).toBe('25 12.5 50 25');
    expect(scaleSvgViewBox(box, SVG_MAX_SCALE)).toBe('48.75 24.375 2.5 1.25');
    expect(scaleSvgViewBox(box, 0)).toBe('0 0 100 50');
  });

  it('像素拖拽按视口比例换算成 viewBox 平移', () => {
    const box: SvgViewBox = { x: 0, y: 0, width: 100, height: 100 };
    expect(scaleSvgViewBox(box, 1, { x: 50, y: -25 }, { width: 200, height: 200 })).toBe('-25 12.5 100 100');
  });
});

describe('loadSvgMarkup', () => {
  it('裸源码直接净化', async () => {
    const out = await loadSvgMarkup(SVG);
    expect(out).toContain('viewBox="0 0 24 24"');
    expect(out).toContain('width="100%"');
  });

  it('blob: 源按 Blob.type 与文本内容识别', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'image/svg+xml' },
      blob: async () => new Blob([SVG], { type: 'image/svg+xml' }),
    })));
    const out = await loadSvgMarkup('blob:http://localhost/vector-1');
    expect(out).toContain('<rect');
  });

  it('位图 blob 与非 svg 地址返回 null，保持位图分支', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'image/png' },
      blob: async () => new Blob(['\u0089PNG'], { type: 'image/png' }),
    })));
    expect(await loadSvgMarkup('blob:http://localhost/raster-1')).toBeNull();
    expect(await loadSvgMarkup('https://example.com/photo.png')).toBeNull();
    expect(await loadSvgMarkup('IDB:job-1-0')).toBeNull();
    expect(await loadSvgMarkup('MULTI_URL:a|||b')).toBeNull();
  });
});
