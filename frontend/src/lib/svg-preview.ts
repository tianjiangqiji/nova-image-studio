/**
 * SVG 矢量预览助手。
 *
 * <img src="*.svg"> 在浏览器里会按 intrinsic size 光栅化一次，之后 CSS transform
 * 放大只是拉伸那张位图，边缘会糊。把 SVG 解析成内联 DOM 后，浏览器在每一帧按路径
 * 重新光栅化，缩放才是真正的无损。这里负责：识别各种预览源 → 取出 SVG 源码 →
 * 净化 → 交给 viewer 内联渲染。
 */

import { t } from './i18n';

/** 矢量预览允许的放大上限；位图仍沿用原来的 10 倍上限。 */
export const SVG_MAX_SCALE = 40;

/**
 * CSS `transform: scale()` 会把元素当成已光栅化的纹理拉伸，内联 SVG 也会糊。
 * 改用 viewBox 缩放：元素尺寸恒等于视口，路径按新坐标重新光栅化，才是真无损。
 */
export interface SvgViewBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getSvgViewBox(markup: string): SvgViewBox | null {
  const match = markup.match(/<svg\b[^>]*\bviewBox\s*=\s*["']([^"']+)["']/i);
  if (!match) return null;
  const parts = match[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isFinite(part))) return null;
  const [x, y, width, height] = parts;
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

/**
 * 以 viewBox 中心为锚点缩放，并把像素拖拽换算成 viewBox 坐标平移。
 * 返回可直接写回 `viewBox` 的字符串；全程不触碰 CSS transform，浏览器按新
 * 坐标重新光栅化路径，放大 40 倍依然是锐利矢量。
 */
export function scaleSvgViewBox(
  box: SvgViewBox,
  scale: number,
  pan?: { x: number; y: number },
  viewport?: { width: number; height: number },
): string {
  const safeScale = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const width = box.width / safeScale;
  const height = box.height / safeScale;
  const centerX = box.x + (box.width - width) / 2;
  const centerY = box.y + (box.height - height) / 2;
  // 拖拽 +x 像素视觉上内容右移，对应 viewBox 的 x 减小。
  const unitPerPxX = viewport && viewport.width > 0 ? width / viewport.width : 0;
  const unitPerPxY = viewport && viewport.height > 0 ? height / viewport.height : 0;
  const x = centerX - (pan?.x ?? 0) * unitPerPxX;
  const y = centerY - (pan?.y ?? 0) * unitPerPxY;
  return `${x} ${y} ${width} ${height}`;
}

const SVG_MIME_RE = /image\/svg\+xml|\bsvg\b/i;
const DATA_URL_RE = /^data:([^,]*),([\s\S]*)$/;
const BASE64_ONLY_RE = /^[A-Za-z0-9+/=\s]+$/;
const DANGEROUS_TAGS = new Set([
  'script', 'foreignobject', 'iframe', 'object', 'embed', 'link', 'meta',
  'base', 'audio', 'video', 'canvas', 'frame', 'frameset',
]);

export function isSvgMimeType(mimeType?: string | null): boolean {
  if (!mimeType) return false;
  return SVG_MIME_RE.test(mimeType);
}

/** 去掉 BOM、XML 声明、注释、DOCTYPE 后判断是否以 <svg 开头。 */
export function isLikelySvgMarkup(text: string): boolean {
  if (!text) return false;
  const probe = text
    .replace(/^\uFEFF/, '')
    .replace(/^(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>|\s)+/i, '');
  if (!/^<svg[\s>/]/i.test(probe)) return false;
  return !/<html[\s>]/i.test(text);
}

function decodeBase64Utf8(payload: string): string | null {
  try {
    if (typeof atob !== 'function') return null;
    const binary = atob(payload.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    const percent = Array.from(bytes, byte => `%${byte.toString(16).padStart(2, '0')}`).join('');
    return decodeURIComponent(percent);
  } catch {
    return null;
  }
}

/**
 * 从一个字符串值里解出 SVG 源码，解不出返回 null。
 *
 * 覆盖：裸 <svg> 源码、data:image/svg+xml 的 base64 / 百分号编码形式、
 * data:image/png;base64 里其实塞着 SVG 文本（job-store 兜底会这么包）、
 * 以及没有 data: 前缀的裸 base64 SVG 文本。
 */
export function decodeSvgSourceValue(value: string): string | null {
  if (!value) return null;
  const source = value.trim();
  if (isLikelySvgMarkup(source)) return source;

  const dataMatch = source.match(DATA_URL_RE);
  if (dataMatch) {
    const rawBody = dataMatch[2];
    // job-store 兜底会把 SVG 源码原文塞进 data:image/png;base64, 后面，
    // 所以 body 原样、百分号解码、base64 解码三种形态都要试。
    const candidates: string[] = [rawBody];
    try {
      candidates.push(decodeURIComponent(rawBody));
    } catch {
      // 不是合法百分号编码，跳过。
    }
    const decoded = decodeBase64Utf8(rawBody);
    if (decoded) candidates.push(decoded);
    for (const candidate of candidates) {
      if (isLikelySvgMarkup(candidate)) return candidate;
    }
    return null;
  }

  if (BASE64_ONLY_RE.test(source) && source.length >= 8) {
    const decoded = decodeBase64Utf8(source);
    if (decoded && isLikelySvgMarkup(decoded)) return decoded;
  }
  return null;
}

function isSafeSvgHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('#')) return true;
  // 内嵌位图允许；内嵌 SVG / 文本 / 外链一律拒绝，避免嵌套脚本与外带请求。
  return /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,/i.test(trimmed);
}

function isSafeSvgStyle(style: string): boolean {
  const compact = style.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
  return !/javascript:|vbscript:|expression\(|@import|behavior:|-moz-binding|url\((?!['"]?data:image\/)/.test(compact);
}

function parsePositiveNumber(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * 严格 XML 解析；模型输出常带 XML 瑕疵（未声明 xlink 前缀、未转义 & 等），
 * 这类 SVG 用 <img> 本来就渲染不出来，内联预览先补命名空间/转义再重试，
 * 保持 SVG namespace 才能让序列化结果干净；仍失败才用 HTML foreign content 兜底。
 */
function parseSvgDocument(markup: string): Element | null {
  const parser = new DOMParser();
  const isSvgRoot = (doc: Document): Element | null => {
    const root = doc.documentElement;
    if (!root || (root.localName || root.tagName || '').toLowerCase() !== 'svg') return null;
    return doc.getElementsByTagName('parsererror').length === 0 ? root : null;
  };
  const direct = isSvgRoot(parser.parseFromString(markup, 'image/svg+xml'));
  if (direct) return direct;

  let repaired = markup;
  if (/xlink:/i.test(repaired) && !/xmlns:xlink=/i.test(repaired)) {
    repaired = repaired.replace(/<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  }
  if (!/xmlns=/i.test(repaired)) {
    repaired = repaired.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  // XML 里裸 & 非法，但模型输出里很常见；只替换不构成实体的那些。
  repaired = repaired.replace(/&(?!#\d+;|#x[0-9a-f]+;|[a-z][a-z0-9]*;)/gi, '&amp;');
  const retry = isSvgRoot(parser.parseFromString(repaired, 'image/svg+xml'));
  if (retry) return retry;

  return parser.parseFromString(markup, 'text/html').querySelector('svg');
}

/**
 * 净化并归一化 SVG，使其能安全地内联到页面并铺满预览容器。
 * 解析失败时抛错，调用方应退回原来的 <img> 渲染。
 */
export function sanitizeSvgMarkup(markup: string): string {
  if (!isLikelySvgMarkup(markup)) throw new Error(t('slice.errors.svgInvalidMarkup'));
  if (typeof DOMParser === 'undefined' || typeof XMLSerializer === 'undefined') {
    throw new Error(t('slice.errors.svgParseUnsupported'));
  }

  const root = parseSvgDocument(markup);
  if (!root) throw new Error(t('slice.errors.svgMissingRoot'));

  const elements: Element[] = [root, ...Array.from(root.querySelectorAll('*'))];
  for (const el of elements) {
    const tag = (el.localName || el.tagName || '').toLowerCase();
    if (DANGEROUS_TAGS.has(tag)) {
      el.parentNode?.removeChild(el);
      continue;
    }
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value;
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (name === 'href' || name === 'xlink:href' || name.endsWith(':href')) {
        if (!isSafeSvgHref(value)) el.removeAttribute(attr.name);
      } else if (name === 'style' && !isSafeSvgStyle(value)) {
        el.removeAttribute(attr.name);
      } else if ((name === 'src' || name === 'srcdoc' || name === 'data') && !/^data:image\//i.test(value.trim())) {
        el.removeAttribute(attr.name);
      }
    }
  }

  for (const styleEl of Array.from(root.querySelectorAll('style'))) {
    if (!isSafeSvgStyle(styleEl.textContent || '')) styleEl.textContent = '';
  }

  let viewBox = root.getAttribute('viewBox');
  const width = parsePositiveNumber(root.getAttribute('width'));
  const height = parsePositiveNumber(root.getAttribute('height'));
  if (!viewBox && width && height) {
    viewBox = `0 0 ${width} ${height}`;
    root.setAttribute('viewBox', viewBox);
  }
  if (viewBox) {
    root.setAttribute('width', '100%');
    root.setAttribute('height', '100%');
    if (!root.getAttribute('preserveAspectRatio')) {
      root.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    }
  }
  if (!root.getAttribute('focusable')) root.setAttribute('focusable', 'false');
  try {
    if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  } catch {
    // xmlns 在部分 XML DOM 实现里是保留属性，序列化时会自动补上。
  }

  return new XMLSerializer().serializeToString(root);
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

function looksLikeSvgUrl(url: string): boolean {
  if (/\.svg(?:$|[?#])/i.test(url)) return true;
  return /[?&](?:format|type|output|ext)=svg/i.test(url);
}

async function fetchSvgText(url: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const declaredSvg = isSvgMimeType(blob.type) || isSvgMimeType(response.headers.get('content-type'));
    const text = await readBlobText(blob);
    if (!declaredSvg && !isLikelySvgMarkup(text)) return null;
    return isLikelySvgMarkup(text) ? text : decodeSvgSourceValue(text);
  } catch {
    return null;
  }
}

/**
 * 按预览 src 载入并净化 SVG 源码；不是 SVG、或载入/净化失败时返回 null，
 * viewer 会继续用位图 <img> 分支渲染，保证不回退到空白。
 */
export async function loadSvgMarkup(src: string): Promise<string | null> {
  if (!src) return null;

  const direct = decodeSvgSourceValue(src);
  if (direct) {
    try {
      return sanitizeSvgMarkup(direct);
    } catch {
      return null;
    }
  }

  let target = src;
  if (target.startsWith('URL:')) target = target.slice(4);
  // IDB: / MULTI_URL: 需要异步的 job-store 解析，viewer 拿到的通常已是解析后的 URL。
  if (target.startsWith('IDB:') || target.startsWith('MULTI_URL:')) return null;

  const isBlob = target.startsWith('blob:');
  const isHttp = /^https?:\/\//i.test(target) || target.startsWith('/');
  if (!isBlob && !isHttp) return null;
  // 位图 URL 不做无谓的整文件读取，只有看起来像 SVG 的地址才尝试。
  if (!isBlob && !looksLikeSvgUrl(target)) return null;

  const text = await fetchSvgText(target);
  if (!text) return null;
  try {
    return sanitizeSvgMarkup(text);
  } catch {
    return null;
  }
}
