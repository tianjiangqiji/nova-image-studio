// 像素画布引擎：调色板索引 + 单层多帧。
//
// 设计取舍：
// - 用「调色板下标」而不是 RGB，GIF 编码天然对齐，存档也能压得很小；
// - 0 号固定透明，绘制时不需要额外 alpha 字段；
// - 所有操作都在副本上做，返回新文档 —— React 状态更新不需要 diff。

import type { PixelDocument, PixelFrame } from './types';
import {
  DEFAULT_PIXEL_FPS,
  MAX_PIXEL_FPS,
  MAX_PIXEL_FRAMES,
  MIN_PIXEL_FPS,
} from './types';

export const MAX_PALETTE_COLORS = 64;
export const MAX_BLIT_SIDE = 128;
export const MAX_READ_SIDE = 48;
export const PIXEL_MIN_SIZE = 8;
export const PIXEL_MAX_SIZE = 512;
export const TRANSPARENT = 0;

/** 起手调色板：16 色，够铺色阶又不逼模型自己配。 */
export const BASE_PALETTE = [
  'transparent',
  '#000000',
  '#1d2b53',
  '#7e2553',
  '#008751',
  '#ab5236',
  '#5f574f',
  '#c2c3c7',
  '#fff1e8',
  '#ff004d',
  '#ffa300',
  '#ffec27',
  '#00e436',
  '#29adff',
  '#83769c',
  '#ff77a8',
  '#ffccaa',
];

export function normalizeHexColor(input: string): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim().toLowerCase();
  if (!raw) return null;
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(raw);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const long = /^#?([0-9a-f]{6})$/.exec(raw);
  if (long) return `#${long[1]}`;
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHexColor(hex);
  if (!normalized) return [0, 0, 0];
  return [
    Number.parseInt(normalized.slice(1, 3), 16),
    Number.parseInt(normalized.slice(3, 5), 16),
    Number.parseInt(normalized.slice(5, 7), 16),
  ];
}

export function clampSize(value: number): number {
  if (!Number.isFinite(value)) return 64;
  return Math.min(PIXEL_MAX_SIZE, Math.max(PIXEL_MIN_SIZE, Math.round(value)));
}

export function createPixelFrame(width: number, height: number, name: string, id: string): PixelFrame {
  return { id, name, pixels: new Uint8Array(width * height) };
}

export function nextFrameId(doc: PixelDocument): string {
  for (let i = 1; i < 1000; i += 1) {
    const id = `f${i}`;
    if (!doc.frames.some((frame) => frame.id === id)) return id;
  }
  return `f${Date.now()}`;
}

export function createPixelDocument(width: number, height: number, fps = DEFAULT_PIXEL_FPS): PixelDocument {
  const size = clampSize(width);
  const heightSize = clampSize(height);
  const frame = createPixelFrame(size, heightSize, '帧 1', 'f1');
  return {
    width: size,
    height: heightSize,
    palette: [...BASE_PALETTE],
    frames: [frame],
    activeFrameId: frame.id,
    fps: Math.min(MAX_PIXEL_FPS, Math.max(MIN_PIXEL_FPS, fps)),
  };
}

export function clonePixelDocument(doc: PixelDocument): PixelDocument {
  return {
    ...doc,
    palette: [...doc.palette],
    frames: doc.frames.map((frame) => ({ ...frame, pixels: new Uint8Array(frame.pixels) })),
  };
}

export function getFrame(doc: PixelDocument, frameId?: string): PixelFrame {
  return doc.frames.find((frame) => frame.id === (frameId || doc.activeFrameId)) ?? doc.frames[0];
}

/** 按颜色取调色板下标；调色板满了就取最接近的颜色。 */
export function paletteIndexOf(palette: string[], color: string): number {
  const hex = normalizeHexColor(color);
  if (!hex) return TRANSPARENT;
  const existing = palette.indexOf(hex);
  if (existing >= 0) return existing;
  if (palette.length < MAX_PALETTE_COLORS) {
    palette.push(hex);
    return palette.length - 1;
  }
  const [r, g, b] = hexToRgb(hex);
  let best = 1;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let index = 1; index < palette.length; index += 1) {
    const [pr, pg, pb] = hexToRgb(palette[index]);
    const distance = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  return best;
}

export type PixelPattern = 'checker' | 'bayer2' | 'bayer4' | 'hgrad' | 'vgrad';

export type PixelOp =
  | { op: 'clear'; color?: string }
  | { op: 'pixel'; x: number; y: number; color: string }
  | { op: 'rect'; x: number; y: number; w: number; h: number; color: string; fill?: boolean; thickness?: number }
  | { op: 'line'; x0: number; y0: number; x1: number; y1: number; color: string; thickness?: number }
  | { op: 'ellipse'; cx: number; cy: number; rx: number; ry: number; color: string; fill?: boolean }
  | { op: 'polygon'; points: [number, number][]; color: string; fill?: boolean }
  | { op: 'flood_fill'; x: number; y: number; color: string; tolerance?: number; contiguous?: boolean }
  | { op: 'erase_rect'; x: number; y: number; w: number; h: number }
  | { op: 'blit'; x: number; y: number; legend: Record<string, string>; rows: string[] }
  | {
      op: 'dither_rect';
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      colorB?: string;
      pattern?: PixelPattern;
      ratio?: number;
    }
  | { op: 'outline'; color: string; connectivity?: 4 | 8 }
  | { op: 'replace_color'; from: string; to: string }
  | { op: 'mirror'; axis?: 'x' | 'y' };

interface PaintTarget {
  doc: PixelDocument;
  frame: PixelFrame;
  changed: number;
}

function setPixel(target: PaintTarget, x: number, y: number, index: number): void {
  const { width, height } = target.doc;
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= width || py >= height) return;
  const offset = py * width + px;
  if (target.frame.pixels[offset] === index) return;
  target.frame.pixels[offset] = index;
  target.changed += 1;
}

function fillRect(target: PaintTarget, x: number, y: number, w: number, h: number, index: number): void {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) setPixel(target, px, py, index);
  }
}

function strokeRect(target: PaintTarget, x: number, y: number, w: number, h: number, index: number, thickness: number): void {
  const t = Math.max(1, Math.round(thickness));
  for (let i = 0; i < t; i += 1) {
    for (let px = x + i; px < x + w - i; px += 1) {
      setPixel(target, px, y + i, index);
      setPixel(target, px, y + h - 1 - i, index);
    }
    for (let py = y + i; py < y + h - i; py += 1) {
      setPixel(target, x + i, py, index);
      setPixel(target, x + w - 1 - i, py, index);
    }
  }
}

function drawLine(target: PaintTarget, x0: number, y0: number, x1: number, y1: number, index: number, thickness = 1): void {
  const t = Math.max(1, Math.round(thickness));
  let x = Math.round(x0);
  let y = Math.round(y0);
  const endX = Math.round(x1);
  const endY = Math.round(y1);
  const dx = Math.abs(endX - x);
  const dy = Math.abs(endY - y);
  const stepX = x < endX ? 1 : -1;
  const stepY = y < endY ? 1 : -1;
  let error = dx - dy;
  const stamp = (cx: number, cy: number) => {
    const half = Math.floor(t / 2);
    for (let oy = -half; oy < t - half; oy += 1) {
      for (let ox = -half; ox < t - half; ox += 1) setPixel(target, cx + ox, cy + oy, index);
    }
  };
  for (;;) {
    stamp(x, y);
    if (x === endX && y === endY) break;
    const e2 = error * 2;
    if (e2 > -dy) {
      error -= dy;
      x += stepX;
    }
    if (e2 < dx) {
      error += dx;
      y += stepY;
    }
  }
}

function drawEllipse(
  target: PaintTarget,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  index: number,
  fill: boolean,
): void {
  const radiusX = Math.max(1, Math.abs(rx));
  const radiusY = Math.max(1, Math.abs(ry));
  for (let py = Math.floor(cy - radiusY); py <= Math.ceil(cy + radiusY); py += 1) {
    for (let px = Math.floor(cx - radiusX); px <= Math.ceil(cx + radiusX); px += 1) {
      const nx = (px - cx) / radiusX;
      const ny = (py - cy) / radiusY;
      const distance = nx * nx + ny * ny;
      if (fill ? distance <= 1 : distance <= 1 && distance >= 0.62) setPixel(target, px, py, index);
    }
  }
}

function drawPolygon(
  target: PaintTarget,
  points: [number, number][],
  index: number,
  fill: boolean,
): void {
  if (points.length < 2) return;
  for (let i = 0; i < points.length; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    drawLine(target, x0, y0, x1, y1, index, 1);
  }
  if (!fill || points.length < 3) return;
  const ys = points.map((point) => point[1]);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  for (let py = Math.ceil(minY); py <= Math.floor(maxY); py += 1) {
    const crossings: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const [x0, y0] = points[i];
      const [x1, y1] = points[(i + 1) % points.length];
      if ((y0 <= py && y1 > py) || (y1 <= py && y0 > py)) {
        crossings.push(x0 + ((py - y0) / (y1 - y0)) * (x1 - x0));
      }
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      for (let px = Math.ceil(crossings[i]); px <= Math.floor(crossings[i + 1]); px += 1) {
        setPixel(target, px, py, index);
      }
    }
  }
}

function drawFloodFill(
  target: PaintTarget,
  x: number,
  y: number,
  index: number,
  tolerance: number,
  contiguous: boolean,
): void {
  const { width, height, palette } = target.doc;
  const startX = Math.round(x);
  const startY = Math.round(y);
  if (startX < 0 || startY < 0 || startX >= width || startY >= height) return;
  const source = target.frame.pixels[startY * width + startX];
  if (source === index) return;
  const [sr, sg, sb] = source === TRANSPARENT ? [0, 0, 0] : hexToRgb(palette[source] ?? '#000000');
  const [tr, tg, tb] = index === TRANSPARENT ? [0, 0, 0] : hexToRgb(palette[index] ?? '#000000');
  const sourceMatches = (offset: number): boolean => {
    const value = target.frame.pixels[offset];
    if (value === source) return true;
    if (tolerance <= 0 || value === TRANSPARENT) return false;
    const [r, g, b] = hexToRgb(palette[value] ?? '#000000');
    return Math.abs(r - sr) <= tolerance && Math.abs(g - sg) <= tolerance && Math.abs(b - sb) <= tolerance;
  };

  if (!contiguous) {
    for (let offset = 0; offset < target.frame.pixels.length; offset += 1) {
      if (sourceMatches(offset)) {
        if (target.frame.pixels[offset] === index) continue;
        target.frame.pixels[offset] = index;
        target.changed += 1;
      }
    }
    return;
  }

  // 颜色同样是目标色时容差填充会死循环，先标记再统一上色。
  const visited = new Uint8Array(width * height);
  const queue: number[] = [startY * width + startX];
  while (queue.length) {
    const offset = queue.pop() as number;
    if (visited[offset]) continue;
    visited[offset] = 1;
    if (!sourceMatches(offset)) continue;
    if (target.frame.pixels[offset] !== index) {
      target.frame.pixels[offset] = index;
      target.changed += 1;
    }
    const px = offset % width;
    const py = Math.floor(offset / width);
    if (px > 0) queue.push(offset - 1);
    if (px + 1 < width) queue.push(offset + 1);
    if (py > 0) queue.push(offset - width);
    if (py + 1 < height) queue.push(offset + width);
  }
  void tr;
  void tg;
  void tb;
}

const DITHER_MATRIX: Record<'checker' | 'bayer2' | 'bayer4', number[]> = {
  checker: [0, 1, 1, 0],
  bayer2: [0, 2, 3, 1],
  bayer4: [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5],
};

function drawDither(
  target: PaintTarget,
  op: Extract<PixelOp, { op: 'dither_rect' }>,
): void {
  const pattern = op.pattern ?? 'checker';
  const colorA = paletteIndexOf(target.doc.palette, op.color);
  const colorB = op.colorB ? paletteIndexOf(target.doc.palette, op.colorB) : TRANSPARENT;
  const ratio = Math.min(1, Math.max(0, op.ratio ?? 0.5));
  const size = pattern === 'checker' || pattern === 'bayer2' ? 2 : 4;
  const matrix = pattern === 'bayer4' || pattern === 'bayer2' || pattern === 'checker' ? DITHER_MATRIX[pattern] : null;
  const max = size * size;
  for (let py = 0; py < op.h; py += 1) {
    for (let px = 0; px < op.w; px += 1) {
      const gx = px % size;
      const gy = py % size;
      let useA: boolean;
      if (matrix) {
        const threshold = (matrix[gy * size + gx] + 0.5) / max;
        useA = threshold < ratio;
      } else if (pattern === 'hgrad') {
        useA = (px + 0.5) / Math.max(1, op.w) < ratio;
      } else {
        useA = (py + 0.5) / Math.max(1, op.h) < ratio;
      }
      setPixel(target, op.x + px, op.y + py, useA ? colorA : colorB);
    }
  }
}

function blitRows(target: PaintTarget, op: Extract<PixelOp, { op: 'blit' }>): void {
  const legend = op.legend ?? {};
  const charToIndex = new Map<string, number>();
  for (const [char, color] of Object.entries(legend)) {
    charToIndex.set(char, paletteIndexOf(target.doc.palette, color));
  }
  const rows = op.rows ?? [];
  if (rows.length > MAX_BLIT_SIDE) return;
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const cells = expandBlitRow(row);
    if (cells.length > MAX_BLIT_SIDE) continue;
    for (let col = 0; col < cells.length; col += 1) {
      const char = cells[col];
      if (char === '.' || char === ' ') continue;
      const index = charToIndex.get(char);
      if (index === undefined) continue;
      setPixel(target, op.x + col, op.y + rowIndex, index);
    }
  }
}

/** rle 行：`rle:3.2K1.` = 3 个透明、2 个 K、1 个透明。 */
export function expandBlitRow(row: string): string[] {
  if (!row.startsWith('rle:')) return [...row];
  const body = row.slice(4);
  const out: string[] = [];
  const pattern = /(\d+)([\s\S])/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    const count = Number.parseInt(match[1], 10);
    for (let i = 0; i < count; i += 1) out.push(match[2]);
  }
  return out;
}

function outlinePixels(target: PaintTarget, color: string, connectivity: 4 | 8): void {
  const { width, height } = target.doc;
  const source = new Uint8Array(target.frame.pixels);
  const index = paletteIndexOf(target.doc.palette, color);
  const neighbours: Array<[number, number]> =
    connectivity === 8
      ? [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ]
      : [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (source[y * width + x] !== TRANSPARENT) continue;
      const touching = neighbours.some(([dx, dy]) => {
        const nx = x + dx;
        const ny = y + dy;
        return nx >= 0 && ny >= 0 && nx < width && ny < height && source[ny * width + nx] !== TRANSPARENT;
      });
      if (touching) setPixel(target, x, y, index);
    }
  }
}

function applyOp(target: PaintTarget, op: PixelOp): void {
  const { width, height } = target.doc;
  switch (op.op) {
    case 'clear': {
      const index = op.color ? paletteIndexOf(target.doc.palette, op.color) : TRANSPARENT;
      for (let offset = 0; offset < target.frame.pixels.length; offset += 1) {
        if (target.frame.pixels[offset] === index) continue;
        target.frame.pixels[offset] = index;
        target.changed += 1;
      }
      return;
    }
    case 'pixel':
      setPixel(target, op.x, op.y, paletteIndexOf(target.doc.palette, op.color));
      return;
    case 'rect': {
      const index = paletteIndexOf(target.doc.palette, op.color);
      if (op.fill === false) strokeRect(target, op.x, op.y, op.w, op.h, index, op.thickness ?? 1);
      else fillRect(target, op.x, op.y, op.w, op.h, index);
      return;
    }
    case 'line':
      drawLine(target, op.x0, op.y0, op.x1, op.y1, paletteIndexOf(target.doc.palette, op.color), op.thickness ?? 1);
      return;
    case 'ellipse':
      drawEllipse(
        target,
        op.cx,
        op.cy,
        op.rx,
        op.ry,
        paletteIndexOf(target.doc.palette, op.color),
        op.fill !== false,
      );
      return;
    case 'polygon':
      drawPolygon(target, op.points, paletteIndexOf(target.doc.palette, op.color), op.fill !== false);
      return;
    case 'flood_fill':
      drawFloodFill(
        target,
        op.x,
        op.y,
        paletteIndexOf(target.doc.palette, op.color),
        Math.max(0, op.tolerance ?? 0),
        op.contiguous !== false,
      );
      return;
    case 'erase_rect':
      fillRect(target, op.x, op.y, op.w, op.h, TRANSPARENT);
      return;
    case 'blit':
      blitRows(target, op);
      return;
    case 'dither_rect':
      drawDither(target, op);
      return;
    case 'outline':
      outlinePixels(target, op.color, op.connectivity === 8 ? 8 : 4);
      return;
    case 'replace_color': {
      const from = paletteIndexOf(target.doc.palette, op.from);
      const to = paletteIndexOf(target.doc.palette, op.to);
      if (from === to) return;
      for (let offset = 0; offset < target.frame.pixels.length; offset += 1) {
        if (target.frame.pixels[offset] === from) {
          target.frame.pixels[offset] = to;
          target.changed += 1;
        }
      }
      return;
    }
    case 'mirror': {
      const axis = op.axis === 'y' ? 'y' : 'x';
      if (axis === 'x') {
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < Math.floor(width / 2); x += 1) {
            const from = target.frame.pixels[y * width + x];
            const offset = y * width + (width - 1 - x);
            if (target.frame.pixels[offset] !== from) {
              target.frame.pixels[offset] = from;
              target.changed += 1;
            }
          }
        }
      } else {
        for (let y = 0; y < Math.floor(height / 2); y += 1) {
          for (let x = 0; x < width; x += 1) {
            const from = target.frame.pixels[y * width + x];
            const offset = (height - 1 - y) * width + x;
            if (target.frame.pixels[offset] !== from) {
              target.frame.pixels[offset] = from;
              target.changed += 1;
            }
          }
        }
      }
      return;
    }
    default:
      return;
  }
}

export interface PixelOpsResult {
  doc: PixelDocument;
  changed: number;
}

export function applyPixelOps(doc: PixelDocument, frameId: string | undefined, ops: PixelOp[]): PixelOpsResult {
  const target = getFrame(doc, frameId);
  const next: PixelDocument = clonePixelDocument(doc);
  next.activeFrameId = target.id;
  const nextFrame = next.frames.find((frame) => frame.id === target.id) ?? next.frames[0];
  const paint: PaintTarget = { doc: next, frame: nextFrame, changed: 0 };
  for (const op of ops) applyOp(paint, op);
  return { doc: next, changed: paint.changed };
}

/** 渲染成 RGBA，交给 canvas.putImageData 或 GIF 编码。 */
export function renderFrameRgba(doc: PixelDocument, frameId?: string): Uint8ClampedArray {
  const frame = getFrame(doc, frameId);
  const out = new Uint8ClampedArray(doc.width * doc.height * 4);
  for (let i = 0; i < frame.pixels.length; i += 1) {
    const index = frame.pixels[i];
    if (index === TRANSPARENT) continue;
    const [r, g, b] = hexToRgb(doc.palette[index] ?? '#000000');
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
  return out;
}

const MATRIX_CHARS = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz@#$%&*+=?';

export interface RegionMatrix {
  frameId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  legend: Record<string, string>;
  rows: string[];
  note?: string;
}

function buildMatrix(
  doc: PixelDocument,
  frameId: string | undefined,
  rect: { x: number; y: number; w: number; h: number },
  step: number,
): RegionMatrix {
  const frame = getFrame(doc, frameId);
  const x0 = Math.max(0, Math.min(doc.width - 1, Math.round(rect.x)));
  const y0 = Math.max(0, Math.min(doc.height - 1, Math.round(rect.y)));
  const w = Math.max(1, Math.min(rect.w, doc.width - x0));
  const h = Math.max(1, Math.min(rect.h, doc.height - y0));
  const used = new Map<number, string>();
  const legend: Record<string, string> = { '.': 'transparent' };
  const rows: string[] = [];
  for (let y = 0; y < h; y += step) {
    let row = '';
    for (let x = 0; x < w; x += step) {
      const index = frame.pixels[(y0 + y) * doc.width + x0 + x];
      if (index === TRANSPARENT) {
        row += '.';
        continue;
      }
      let char = used.get(index);
      if (!char) {
        char = MATRIX_CHARS[used.size] ?? '#';
        used.set(index, char);
        legend[char] = doc.palette[index] ?? '#000000';
      }
      row += char;
    }
    rows.push(row);
  }
  return { frameId: frame.id, x: x0, y: y0, w, h, legend, rows };
}

export function readRegionMatrix(
  doc: PixelDocument,
  frameId: string | undefined,
  rect: { x: number; y: number; w: number; h: number },
): RegionMatrix {
  const w = Math.min(MAX_READ_SIDE, Math.max(1, Math.round(rect.w)));
  const h = Math.min(MAX_READ_SIDE, Math.max(1, Math.round(rect.h)));
  return buildMatrix(doc, frameId, { ...rect, w, h }, 1);
}

/** 整幅缩略矩阵：文字模型唯一的「看整体」手段。 */
export function overviewMatrix(doc: PixelDocument, frameId?: string, maxSide = 32): RegionMatrix {
  const step = Math.max(1, Math.ceil(Math.max(doc.width, doc.height) / maxSide));
  const matrix = buildMatrix(doc, frameId, { x: 0, y: 0, w: doc.width, h: doc.height }, step);
  return { ...matrix, note: `每 ${step}×${step} 像素采样一次` };
}

export interface FrameStats {
  frameId: string;
  filled: number;
  transparent: number;
  colors: Array<{ color: string; count: number }>;
}

export function frameStats(doc: PixelDocument, frameId?: string): FrameStats {
  const frame = getFrame(doc, frameId);
  const counts = new Map<number, number>();
  for (const index of frame.pixels) counts.set(index, (counts.get(index) ?? 0) + 1);
  const colors = [...counts.entries()]
    .filter(([index]) => index !== TRANSPARENT)
    .map(([index, count]) => ({ color: doc.palette[index] ?? '#000000', count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 16);
  const filled = frame.pixels.reduce((sum, index) => sum + (index === TRANSPARENT ? 0 : 1), 0);
  return { frameId: frame.id, filled, transparent: frame.pixels.length - filled, colors };
}

export type PixelFrameOp =
  | { action: 'create'; name?: string }
  | { action: 'duplicate'; sourceFrameId?: string; name?: string }
  | { action: 'delete'; frameId?: string }
  | { action: 'set'; frameId?: string; name?: string; fps?: number; active?: boolean }
  | { action: 'reorder'; frameId?: string; index: number };

export interface FrameOpResult {
  doc: PixelDocument;
  changed: boolean;
  message: string;
}

export function applyFrameOp(doc: PixelDocument, op: PixelFrameOp): FrameOpResult {
  const next = clonePixelDocument(doc);
  switch (op.action) {
    case 'create': {
      if (next.frames.length >= MAX_PIXEL_FRAMES) {
        return { doc, changed: false, message: `帧数已达上限 ${MAX_PIXEL_FRAMES}` };
      }
      const frame = createPixelFrame(next.width, next.height, op.name?.trim() || `帧 ${next.frames.length + 1}`, nextFrameId(next));
      next.frames.push(frame);
      next.activeFrameId = frame.id;
      return { doc: next, changed: true, message: `新建 ${frame.name}` };
    }
    case 'duplicate': {
      if (next.frames.length >= MAX_PIXEL_FRAMES) {
        return { doc, changed: false, message: `帧数已达上限 ${MAX_PIXEL_FRAMES}` };
      }
      const source = getFrame(next, op.sourceFrameId);
      const index = next.frames.findIndex((frame) => frame.id === source.id);
      const frame: PixelFrame = {
        id: nextFrameId(next),
        name: op.name?.trim() || `${source.name} 副本`,
        pixels: new Uint8Array(source.pixels),
      };
      next.frames.splice(index + 1, 0, frame);
      next.activeFrameId = frame.id;
      return { doc: next, changed: true, message: `复制为 ${frame.name}` };
    }
    case 'delete': {
      if (next.frames.length <= 1) {
        return { doc, changed: false, message: '至少要保留一帧' };
      }
      const target = getFrame(next, op.frameId);
      next.frames = next.frames.filter((frame) => frame.id !== target.id);
      if (next.activeFrameId === target.id) next.activeFrameId = next.frames[0].id;
      return { doc: next, changed: true, message: `删除 ${target.name}` };
    }
    case 'set': {
      const target = getFrame(next, op.frameId);
      if (typeof op.name === 'string' && op.name.trim()) target.name = op.name.trim();
      if (typeof op.fps === 'number' && Number.isFinite(op.fps)) {
        next.fps = Math.min(MAX_PIXEL_FPS, Math.max(MIN_PIXEL_FPS, Math.round(op.fps)));
      }
      if (op.active !== false) next.activeFrameId = target.id;
      return { doc: next, changed: true, message: `更新 ${target.name}` };
    }
    case 'reorder': {
      const target = getFrame(next, op.frameId);
      const from = next.frames.findIndex((frame) => frame.id === target.id);
      const to = Math.min(next.frames.length - 1, Math.max(0, Math.round(op.index) - 1));
      next.frames.splice(from, 1);
      next.frames.splice(to, 0, target);
      next.activeFrameId = target.id;
      return { doc: next, changed: true, message: `移动到第 ${to + 1} 帧` };
    }
    default:
      return { doc, changed: false, message: '未知的帧操作' };
  }
}

export interface SerializedPixelDocument {
  width: number;
  height: number;
  palette: string[];
  fps: number;
  activeFrameId: string;
  frames: Array<{ id: string; name: string; runs: string }>;
}

export function encodeRuns(pixels: Uint8Array): string {
  const parts: string[] = [];
  let index = 0;
  while (index < pixels.length) {
    const value = pixels[index];
    let count = 1;
    while (index + count < pixels.length && pixels[index + count] === value) count += 1;
    parts.push(`${count.toString(36)}.${value.toString(36)}`);
    index += count;
  }
  return parts.join(',');
}

export function decodeRuns(text: string, length: number): Uint8Array {
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of text.split(',')) {
    if (!part) continue;
    const [countRaw, valueRaw] = part.split('.');
    const count = Number.parseInt(countRaw ?? '0', 36);
    const value = Number.parseInt(valueRaw ?? '0', 36);
    if (!Number.isFinite(count) || !Number.isFinite(value)) continue;
    for (let i = 0; i < count && offset < length; i += 1) {
      out[offset] = value;
      offset += 1;
    }
  }
  return out;
}

export function serializePixelDocument(doc: PixelDocument): SerializedPixelDocument {
  return {
    width: doc.width,
    height: doc.height,
    palette: [...doc.palette],
    fps: doc.fps,
    activeFrameId: doc.activeFrameId,
    frames: doc.frames.map((frame) => ({ id: frame.id, name: frame.name, runs: encodeRuns(frame.pixels) })),
  };
}

export function deserializePixelDocument(raw: SerializedPixelDocument): PixelDocument {
  const width = clampSize(raw.width);
  const height = clampSize(raw.height);
  const frames = raw.frames
    .filter((frame) => typeof frame.id === 'string' && typeof frame.runs === 'string')
    .slice(0, MAX_PIXEL_FRAMES)
    .map((frame) => ({ id: frame.id, name: frame.name || frame.id, pixels: decodeRuns(frame.runs, width * height) }));
  if (!frames.length) return createPixelDocument(width, height, raw.fps);
  return {
    width,
    height,
    palette: raw.palette?.length ? [...raw.palette] : [...BASE_PALETTE],
    frames,
    activeFrameId: frames.some((frame) => frame.id === raw.activeFrameId) ? raw.activeFrameId : frames[0].id,
    fps: Math.min(MAX_PIXEL_FPS, Math.max(MIN_PIXEL_FPS, Math.round(raw.fps || DEFAULT_PIXEL_FPS))),
  };
}
/**
 * 从流式到达的 pixel_draw 参数里取出已经完整闭合的 op 对象。
 * 参数 JSON 还没写完时，只有前面若干个 op 可用——正好拿来做实时预览。
 */
export function extractCompletePixelOps(argsJson: string): PixelOp[] {
  const start = /"ops"\s*:\s*\[/.exec(argsJson);
  if (!start) return [];
  const body = argsJson.slice(start.index + start[0].length);
  const ops: PixelOp[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let opStart = -1;
  for (let i = 0; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') {
      if (depth === 0) opStart = i;
      depth += 1;
      continue;
    }
    if (ch === '}') {
      depth -= 1;
      if (depth === 0 && opStart >= 0) {
        try {
          const parsed: unknown = JSON.parse(body.slice(opStart, i + 1));
          if (parsed && typeof parsed === 'object' && typeof (parsed as { op?: unknown }).op === 'string') {
            ops.push(parsed as PixelOp);
          }
        } catch {
          // 单个 op 残缺就丢弃，等下一次 delta
        }
        opStart = -1;
      }
      continue;
    }
    if (ch === ']' && depth === 0) break;
  }
  return ops;
}
