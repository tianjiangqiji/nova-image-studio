'use client';

import {
  decodeSvgSourceValue,
  getSvgViewBox,
  isLikelySvgMarkup,
  isSvgMimeType,
  sanitizeSvgMarkup,
} from '@/lib/svg-preview';
import { t } from '@/lib/i18n';

/** 素材 AI 描述送视觉模型前的统一分辨率：长边 1024（1K）。 */
export const SVG_RASTER_MAX_EDGE = 1024;

/** 按 viewBox 比例算出 1K 位图尺寸，长边不超过 maxEdge。 */
export function getSvgRasterSize(
  markup: string,
  maxEdge: number = SVG_RASTER_MAX_EDGE,
): { width: number; height: number } {
  const box = getSvgViewBox(markup);
  const aspect = box && box.width > 0 && box.height > 0 ? box.width / box.height : 1;
  const edge = Number.isFinite(maxEdge) && maxEdge > 0 ? Math.round(maxEdge) : SVG_RASTER_MAX_EDGE;
  if (aspect >= 1) {
    return { width: edge, height: Math.max(1, Math.round(edge / aspect)) };
  }
  return { width: Math.max(1, Math.round(edge * aspect)), height: edge };
}

/** jsdom 与部分旧 WebView 的 Blob 没有 text()，统一走 FileReader 兼容。 */
async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  if (typeof FileReader === 'undefined') throw new Error(t('slice.errors.blobTextUnsupported'));
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error(t('slice.errors.blobReadFailed')));
    reader.readAsText(blob);
  });
}

/**
 * 判断素材 blob 是否为 SVG。
 * 优先看 MIME / 文件名特征，旧数据里 MIME 丢失时再读前 2KB 探测源码，
 * 避免把大位图整文件读成字符串。
 */
export async function isSvgAssetBlob(blob: Blob, fileName = ''): Promise<boolean> {
  if (!blob || blob.size === 0) return false;
  if (isSvgMimeType(blob.type) || /\.svg$/i.test(fileName)) return true;
  try {
    const head = await readBlobText(blob.slice(0, 2048));
    return isLikelySvgMarkup(head) || /data:image\/svg/i.test(head);
  } catch {
    return false;
  }
}

function renderSvgToPng(markup: string, maxEdge: number): Promise<string | null> {
  let clean: string;
  try {
    clean = sanitizeSvgMarkup(markup);
  } catch {
    return Promise.resolve(null);
  }
  const { width, height } = getSvgRasterSize(clean, maxEdge);
  // sanitizeSvgMarkup 会把根节点设成 width/height=100% 以铺满预览容器，
  // 但把 100% 尺寸的 SVG 当 <img src> 交给 drawImage 时，浏览器可能拿不到
  // 明确的 intrinsic 尺寸而画出空白。这里改成 1K 具体像素，保证光栅化稳定。
  const sized = clean.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const stripped = attrs
      .replace(/\swidth="[^"]*"/i, '')
      .replace(/\sheight="[^"]*"/i, '');
    return `<svg${stripped} width="${width}" height="${height}">`;
  });
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
  return new Promise<string | null>((resolve) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
          resolve(null);
          return;
        }
        // 透明背景交视觉模型常被渲染成黑底，统一铺白。
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        context.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    image.onerror = () => resolve(null);
    image.src = dataUrl;
  });
}

/**
 * 把 SVG 素材 blob 光栅化为 ≤1K 的 PNG data URL，供视觉模型读取。
 * 视觉模型普遍不接受 image/svg+xml，因此素材 AI 描述前必须先转位图。
 * 非 SVG 或转换失败返回 null，调用方决定回退还是报错。
 */
export async function svgBlobToPngDataUrl(
  blob: Blob,
  maxEdge: number = SVG_RASTER_MAX_EDGE,
): Promise<string | null> {
  if (!(await isSvgAssetBlob(blob))) return null;
  try {
    const text = await readBlobText(blob);
    const markup = decodeSvgSourceValue(text);
    if (!markup) return null;
    return await renderSvgToPng(markup, maxEdge);
  } catch {
    return null;
  }
}
