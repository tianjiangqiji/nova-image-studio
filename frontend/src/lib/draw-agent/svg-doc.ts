// SVG 交付物的提取、校验、修补与预览处理。
//
// 使用 DOMParser 校验 XML 结构、命名空间和引用，预览使用图片模式隔离 SVG。

import type { DrawCanvasSpec } from './types';

export interface SvgIssue {
  level: 'error' | 'warn';
  message: string;
}

export interface SvgReport {
  ok: boolean;
  viewBox: string | null;
  width: number | null;
  height: number | null;
  frames: number;
  elements: number;
  bytes: number;
  issues: SvgIssue[];
}

const OPEN_TAG = /<svg\b[^>]*>/i;
const CLOSE_TAG = /<\/svg\s*>/i;

/** 从代码围栏或闲聊里抠出第一段完整 <svg>…</svg>。 */
export function extractSvg(text: string): string | null {
  if (!text) return null;
  let source = text.trim();
  const fence = /```(?:svg|xml|html)?\s*([\s\S]*?)```/i.exec(source);
  if (fence && OPEN_TAG.test(fence[1])) source = fence[1].trim();
  const start = source.search(OPEN_TAG);
  if (start < 0) return null;
  const close = source.toLowerCase().lastIndexOf('</svg>');
  if (close < start) return null;
  return source.slice(start, close + '</svg>'.length).trim();
}

function readAttr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  if (!match) return null;
  return (match[1] ?? match[2] ?? '').trim();
}

function toNumber(value: string | null): number | null {
  if (!value) return null;
  const num = Number.parseFloat(value.replace(/px$/i, ''));
  return Number.isFinite(num) ? num : null;
}

export function parseViewBox(value: string | null): number[] | null {
  if (!value) return null;
  const parts = value.split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return parts;
}

export function countSvgFrames(svg: string): number {
  const matches = svg.match(/data-frame\s*=\s*("\d+"|'\d+')/gi);
  return matches ? matches.length : 0;
}

function countElements(svg: string): number {
  const matches = svg.match(/<[a-zA-Z][\w:-]*/g);
  return matches ? matches.length : 0;
}

/**
 * 结构 + 画布校验。只读，不改写内容——改写权在模型手里（这是刻意的：
 * 代码替模型补属性会让它永远学不会规范）。
 */
export function validateSvg(svg: string, canvas: DrawCanvasSpec): SvgReport {
  const source = svg.trim();
  const issues: SvgIssue[] = [];
  const open = OPEN_TAG.exec(source);
  let viewBox: string | null = null;
  let width: number | null = null;
  let height: number | null = null;

  if (source) {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    const root = doc.documentElement;
    if (doc.doctype || doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') {
      issues.push({ level: 'error', message: 'SVG XML 结构或命名空间无效' });
    }
    for (const element of Array.from(doc.querySelectorAll('*'))) {
      const name = element.localName.toLowerCase();
      if (element.namespaceURI !== 'http://www.w3.org/2000/svg' || ['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video'].includes(name)) {
        issues.push({ level: 'error', message: 'SVG 包含不允许的元素' });
      }
      for (const attribute of Array.from(element.attributes)) {
        const attr = attribute.localName.toLowerCase();
        const value = attribute.value.trim();
        if (attr.startsWith('on') || ((attr === 'href' || attr === 'src') && value && !value.startsWith('#')) ||
          (attr === 'attributename' && /^(?:[^:]+:)?(?:on|href|src)/i.test(value)) ||
          /(?:javascript\s*:|@import|\\|url\s*\((?!\s*['"]?#))/i.test(value)) {
          issues.push({ level: 'error', message: 'SVG 包含不允许的属性或外部引用' });
        }
      }
      if (name === 'style' && /(?:@import|\\|url\s*\((?!\s*['"]?#))/i.test(element.textContent || '')) {
        issues.push({ level: 'error', message: 'SVG 样式包含不允许的外部引用' });
      }
    }
    if (Array.from(doc.childNodes).some(node => node.nodeType === Node.PROCESSING_INSTRUCTION_NODE)) {
      issues.push({ level: 'error', message: 'SVG 不允许处理指令' });
    }
  }

  if (!source) {
    issues.push({ level: 'error', message: 'SVG 为空' });
  } else if (!open) {
    issues.push({ level: 'error', message: '缺少 <svg> 根元素' });
  } else {
    const tag = open[0];
    viewBox = readAttr(tag, 'viewBox');
    width = toNumber(readAttr(tag, 'width'));
    height = toNumber(readAttr(tag, 'height'));
    const box = parseViewBox(viewBox);
    if (!box) {
      issues.push({ level: 'error', message: `根元素缺少合法 viewBox，应为 "0 0 ${canvas.width} ${canvas.height}"` });
    } else if (box[0] !== 0 || box[1] !== 0 || box[2] !== canvas.width || box[3] !== canvas.height) {
      issues.push({
        level: 'error',
        message: `viewBox 是 "${box.join(' ')}"，必须等于 "0 0 ${canvas.width} ${canvas.height}"`,
      });
    }
    if (width === null || height === null) {
      issues.push({ level: 'warn', message: `根元素建议写死 width="${canvas.width}" height="${canvas.height}"` });
    } else if (width !== canvas.width || height !== canvas.height) {
      issues.push({
        level: 'error',
        message: `根元素尺寸是 ${width}×${height}，必须等于 ${canvas.width}×${canvas.height}`,
      });
    }
  }

  if (source && !CLOSE_TAG.test(source)) {
    issues.push({ level: 'error', message: '缺少 </svg> 结束标签，SVG 没写完' });
  }
  if (/<script\b/i.test(source)) {
    issues.push({ level: 'error', message: '不允许 <script>：交互与动画只能用 SMIL' });
  }
  if (/<foreignObject\b/i.test(source)) {
    issues.push({ level: 'error', message: '不允许 <foreignObject>' });
  }
  if (/\son[a-z]+\s*=\s*(?:"|')/i.test(source)) {
    issues.push({ level: 'error', message: '不允许内联事件属性（onload/onclick 等）' });
  }
  if (/javascript:/i.test(source)) {
    issues.push({ level: 'error', message: '不允许 javascript: URL' });
  }
  if (/(?:href|src)\s*=\s*(?:"|')https?:/i.test(source)) {
    issues.push({ level: 'warn', message: '引用了外部资源，离线打开时会丢失；建议内联或改用矢量图形' });
  }

  const ok = issues.every((issue) => issue.level !== 'error');
  return {
    ok,
    viewBox,
    width,
    height,
    frames: countSvgFrames(source),
    elements: countElements(source),
    bytes: new TextEncoder().encode(source).length,
    issues,
  };
}

/** 预览用净化：去掉脚本与事件属性。校验仍由 validateSvg 负责判错。 */
export function sanitizeSvgForPreview(svg: string): string {
  return svg
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .replace(/((?:href|src)\s*=\s*)(?:"|')\s*javascript:[^"']*(?:"|')/gi, '$1""');
}

/** 图片源化的预览地址：脚本没有执行环境。 */
export function svgPreviewDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sanitizeSvgForPreview(svg))}`;
}

/**
 * 多帧 SVG（<g data-frame="n">）逐帧播放时，把非当前帧隐藏。
 * 只改 style，不动几何——播放误差仅限可见性。
 */
export function applySvgFrameVisibility(svg: string, activeFrame: number): string {
  if (!countSvgFrames(svg)) return svg;
  return svg.replace(/<g\b[^>]*data-frame\s*=\s*("[^"]*"|'[^']*')[^>]*>/gi, (tag) => {
    const raw = /data-frame\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const index = Number.parseInt(raw?.[1] ?? raw?.[2] ?? '', 10);
    const visible = index === activeFrame;
    if (visible) return tag;
    if (/\sstyle\s*=/.test(tag)) return tag.replace(/(\sstyle\s*=\s*["'])([^"']*)/i, '$1$2;display:none');
    return tag.replace(/>$/, ' style="display:none">');
  });
}

export interface PatchResult {
  ok: boolean;
  svg: string;
  error?: string;
}

/**
 * 精确字符串替换。改局部优先走它：整幅重画既贵又容易丢细节。
 * 找不到 / 命中多处都直接报错，让模型先读源码再改，而不是猜。
 */
export function patchSvgText(svg: string, oldText: string, newText: string): PatchResult {
  if (!oldText) {
    return { ok: false, svg, error: 'oldText 不能为空' };
  }
  const first = svg.indexOf(oldText);
  if (first < 0) {
    return { ok: false, svg, error: '当前 SVG 里没有找到 oldText。先用 read_canvas 读出源码，按原样复制要替换的片段。' };
  }
  if (svg.indexOf(oldText, first + 1) >= 0) {
    return { ok: false, svg, error: 'oldText 在源码里命中多处。请带上更多上下文让替换片段唯一。' };
  }
  return { ok: true, svg: svg.slice(0, first) + newText + svg.slice(first + oldText.length) };
}

export interface NumberedSource {
  text: string;
  total: number;
  end: number;
  truncated: boolean;
}

/** 带行号的源码视图：模型据此定位要改的片段。 */
export function svgWithLineNumbers(svg: string, offset = 1, limit = 400): NumberedSource {
  const lines = svg.split(/\r?\n/);
  const total = lines.length;
  const start = Math.max(1, Math.min(offset, total));
  const end = Math.min(total, start + Math.max(1, limit) - 1);
  const width = String(total).length;
  const text = lines
    .slice(start - 1, end)
    .map((line, index) => `${String(start + index).padStart(width, ' ')}| ${line}`)
    .join('\n');
  return { text, total, end, truncated: end < total };
}
// ── 流式预览 ────────────────────────────────────────────────────────────────
// emit_svg 的参数是边生成边到达的：JSON 不完整、标签也没闭合。
// 下面两个函数把「半截参数」变成能安全塞进 DOM 的 SVG，用于绘制过程的实时预览。

const SVG_ARG_START = /"svg"\s*:\s*"/;

/** 从尚未写完的工具参数 JSON 里，尽量抠出 svg 字符串。 */
export function extractSvgFromPartialJson(json: string): string {
  if (!json) return '';
  const start = SVG_ARG_START.exec(json);
  if (!start) return '';
  const body = json.slice(start.index + start[0].length);
  let out = '';
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (ch !== '\\') {
      if (ch === '"') break;
      out += ch;
      continue;
    }
    const next = body[i + 1];
    if (next === undefined) break;
    if (next === 'n') { out += '\n'; i += 1; continue; }
    if (next === 'r') { out += '\r'; i += 1; continue; }
    if (next === 't') { out += '\t'; i += 1; continue; }
    if (next === 'b') { out += '\b'; i += 1; continue; }
    if (next === 'f') { out += '\f'; i += 1; continue; }
    if (next === 'u') {
      const hex = body.slice(i + 2, i + 6);
      if (hex.length === 4 && /^[0-9a-f]{4}$/i.test(hex)) {
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 5;
        continue;
      }
      break;
    }
    out += next;
    i += 1;
  }
  return out.trimStart();
}

/** 补上流式输出里尚未闭合的标签；半截标签直接丢弃。 */
export function closePartialSvg(svg: string): string {
  if (!svg) return '';
  const stack: string[] = [];
  let i = 0;
  let safeEnd = 0;
  const closeAll = (end: number) =>
    svg.slice(0, end) + [...stack].reverse().map((name) => '</' + name + '>').join('');

  while (i < svg.length) {
    const lt = svg.indexOf('<', i);
    if (lt < 0) break;
    if (svg.startsWith('<!--', lt)) {
      const end = svg.indexOf('-->', lt + 4);
      if (end < 0) return closeAll(lt);
      i = end + 3;
      safeEnd = i;
      continue;
    }
    if (svg.startsWith('<![CDATA[', lt)) {
      const end = svg.indexOf(']]>', lt + 9);
      if (end < 0) return closeAll(lt);
      i = end + 3;
      safeEnd = i;
      continue;
    }
    if (svg.startsWith('<?', lt)) {
      const end = svg.indexOf('?>', lt + 2);
      if (end < 0) return closeAll(lt);
      i = end + 2;
      safeEnd = i;
      continue;
    }
    let j = lt + 1;
    let quote: string | null = null;
    while (j < svg.length) {
      const ch = svg[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= svg.length) return closeAll(lt);
    const raw = svg.slice(lt + 1, j);
    safeEnd = j + 1;
    if (raw.startsWith('/')) {
      const name = /^\/\s*([a-zA-Z][\w:.-]*)/.exec(raw)?.[1];
      if (name) {
        const index = stack.lastIndexOf(name);
        if (index >= 0) stack.length = index;
      }
    } else if (!raw.startsWith('!') && !raw.trimEnd().endsWith('/')) {
      const name = /^\s*([a-zA-Z][\w:.-]*)/.exec(raw)?.[1];
      if (name) stack.push(name);
    }
    i = j + 1;
  }
  return closeAll(safeEnd);
}

/** 流式参数 → 可预览的 SVG（未闭合标签自动补全，没有 <svg> 时返回空串）。 */
export function liveSvgFromArgs(argsJson: string): string {
  const raw = extractSvgFromPartialJson(argsJson);
  if (!raw || !/<svg\b/i.test(raw)) return '';
  const closed = closePartialSvg(raw);
  return closed.includes('</svg>') ? closed : closed + '</svg>';
}
