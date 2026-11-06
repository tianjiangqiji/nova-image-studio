import { describe, expect, it, vi } from 'vitest';

import {
  getSvgRasterSize,
  isSvgAssetBlob,
  svgBlobToPngDataUrl,
  SVG_RASTER_MAX_EDGE,
} from '@/lib/svg-raster';

const SVG = '<svg viewBox="0 0 24 12" xmlns="http://www.w3.org/2000/svg"><rect width="24" height="12" fill="red"/></svg>';

describe('getSvgRasterSize', () => {
  it('按 viewBox 比例把长边限制在 1K', () => {
    expect(SVG_RASTER_MAX_EDGE).toBe(1024);
    expect(getSvgRasterSize('<svg viewBox="0 0 24 12"/>')).toEqual({ width: 1024, height: 512 });
    expect(getSvgRasterSize('<svg viewBox="0 0 10 40"/>')).toEqual({ width: 256, height: 1024 });
    expect(getSvgRasterSize('<svg/>', 640)).toEqual({ width: 640, height: 640 });
  });
});

describe('isSvgAssetBlob', () => {
  it('识别 SVG MIME、文件名与源码首部，位图返回 false', async () => {
    expect(await isSvgAssetBlob(new Blob([SVG], { type: 'image/svg+xml' }))).toBe(true);
    expect(await isSvgAssetBlob(new Blob([SVG], { type: '' }), 'a.svg')).toBe(true);
    expect(await isSvgAssetBlob(new Blob([SVG], { type: '' }))).toBe(true);
    expect(await isSvgAssetBlob(new Blob(['not svg'], { type: 'image/png' }))).toBe(false);
  });
});

describe('svgBlobToPngDataUrl', () => {
  it('SVG 转成 1K PNG data URL 再交视觉模型', async () => {
    const drawCalls: number[][] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ({
        fillStyle: '',
        fillRect: () => {},
        drawImage: (_img: unknown, _x: number, _y: number, w: number, h: number) => {
          drawCalls.push([w, h]);
        },
      }) as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(
      () => 'data:image/png;base64,RASTER',
    );
    // jsdom 的 Image 不会触发 onload，手动触发以模拟光栅化完成。
    let loadedSvg = '';
    vi.spyOn(globalThis, 'Image').mockImplementation(() => {
      let onload: (() => void) | null = null;
      let onerror: (() => void) | null = null;
      const image = {
        set onload(fn: (() => void) | null) { onload = fn; },
        get onload() { return onload; },
        set onerror(fn: (() => void) | null) { onerror = fn; },
        get onerror() { return onerror; },
        set src(value: string) {
          loadedSvg = decodeURIComponent(value.split(',').slice(1).join(','));
          queueMicrotask(() => onload?.());
        },
      };
      void onerror;
      return image as unknown as HTMLImageElement;
    });

    const result = await svgBlobToPngDataUrl(new Blob([SVG], { type: 'image/svg+xml' }));
    expect(result).toBe('data:image/png;base64,RASTER');
    expect(drawCalls).toEqual([[1024, 512]]);
    // 送 <img> 的 SVG 必须是具体像素尺寸，而不是 100%，避免 drawImage 画出空白。
    expect(loadedSvg).toContain('width="1024"');
    expect(loadedSvg).toContain('height="512"');
    expect(loadedSvg).not.toContain('width="100%"');

    vi.restoreAllMocks();
  });

  it('位图 blob 不转换，返回 null', async () => {
    expect(await svgBlobToPngDataUrl(new Blob(['x'], { type: 'image/png' }))).toBeNull();
  });
});
