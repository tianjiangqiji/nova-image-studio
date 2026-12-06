import { createPixelDocument } from './pixel-canvas';
import {
  DEFAULT_PIXEL_FPS,
  DEFAULT_PIXEL_SIZE,
  DEFAULT_SVG_CANVAS,
  type DrawArtifact,
  type DrawCanvasSpec,
  type DrawMode,
  type DrawMotion,
} from './types';

/** 建一个空画布：矢量给空字符串（预览显示占位），像素给一张透明单帧。 */
export function createEmptyArtifact(
  mode: DrawMode,
  motion: DrawMotion,
  canvas?: Partial<DrawCanvasSpec>,
): DrawArtifact {
  const min = mode === 'pixel' ? 8 : 64;
  const max = mode === 'pixel' ? 256 : 2048;
  const width = Math.min(max, Math.max(min, Math.round(canvas?.width ?? (mode === 'pixel' ? DEFAULT_PIXEL_SIZE : DEFAULT_SVG_CANVAS.width))));
  const height = Math.min(max, Math.max(min, Math.round(canvas?.height ?? (mode === 'pixel' ? DEFAULT_PIXEL_SIZE : DEFAULT_SVG_CANVAS.height))));
  // 两种模式都保留一份画布对象：预览与工具都能直接读，不用到处判空
  const pixel = mode === 'pixel'
    ? createPixelDocument(width, height, DEFAULT_PIXEL_FPS)
    : createPixelDocument(DEFAULT_PIXEL_SIZE, DEFAULT_PIXEL_SIZE, DEFAULT_PIXEL_FPS);
  return {
    mode,
    motion,
    canvas: { width, height },
    svg: '',
    pixel,
    updatedAt: new Date().toISOString(),
  };
}
