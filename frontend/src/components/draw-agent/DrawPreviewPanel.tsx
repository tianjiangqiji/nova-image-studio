'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Copy, Download, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import {
  applySvgFrameVisibility,
  countSvgFrames,
  sanitizeSvgForPreview,
  validateSvg,
} from '@/lib/draw-agent/svg-doc';
import { frameStats, renderFrameRgba } from '@/lib/draw-agent/pixel-canvas';
import type { DrawArtifact, PixelDocument } from '@/lib/draw-agent/types';
import { encodeFramesToGif, triggerGifDownload } from '@/lib/gif-encoder';

function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

const CHECKER_STYLE = {
  backgroundImage: 'repeating-conic-gradient(rgba(0,0,0,0.055) 0% 25%, transparent 0% 50%)',
  backgroundSize: '16px 16px',
} as const;

function PixelThumb(props: {
  doc: PixelDocument;
  frameId: string;
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  const { doc, frameId, active, label, onClick } = props;
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = doc.width;
    canvas.height = doc.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = renderFrameRgba(doc, frameId);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), doc.width, doc.height), 0, 0);
  }, [doc, frameId]);
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={cn(
        'shrink-0 overflow-hidden rounded-md border p-0.5 transition',
        active ? 'border-primary ring-1 ring-primary/40' : 'border-border hover:border-foreground/30',
      )}
      style={CHECKER_STYLE}
    >
      <canvas ref={ref} className="block size-9" style={{ imageRendering: 'pixelated' }} />
    </button>
  );
}

interface DrawPreviewPanelProps {
  artifact: DrawArtifact;
  /** 流式生成中的半成品 SVG；有值时覆盖画布预览 */
  liveSvg?: string | null;
  /** 流式生成中的像素画布；有值时覆盖像素预览 */
  livePixel?: PixelDocument | null;
  className?: string;
}

export function DrawPreviewPanel({ artifact, liveSvg, livePixel, className }: DrawPreviewPanelProps) {
  const { t } = useI18n();
  const svgText = artifact.mode === 'svg' ? (artifact.svg ?? '') : '';
  const safeSvg = useMemo(() => (svgText ? sanitizeSvgForPreview(svgText) : ''), [svgText]);
  const svgFrames = useMemo(() => (svgText ? countSvgFrames(svgText) : 0), [svgText]);
  const svgReport = useMemo(() => (svgText ? validateSvg(svgText, artifact.canvas) : null), [artifact.canvas, svgText]);

  const [svgFrame, setSvgFrame] = useState(0);
  // 换图时不做 setState 重置，直接把越界的帧号夹回有效范围
  const activeSvgFrame = Math.min(svgFrame, Math.max(0, svgFrames - 1));
  const visibleSvg = useMemo(
    () => (svgFrames > 1 ? applySvgFrameVisibility(safeSvg, activeSvgFrame) : safeSvg),
    [activeSvgFrame, safeSvg, svgFrames],
  );

  const liveText = artifact.mode === 'svg' ? (liveSvg ?? '').trim() : '';
  const liveSafe = useMemo(() => (liveText ? sanitizeSvgForPreview(liveText) : ''), [liveText]);

  const pixelDoc = artifact.mode === 'pixel' ? artifact.pixel : undefined;
  /** 预览优先用流式中的画布，工具执行完再换回正式状态 */
  const viewDoc = artifact.mode === 'pixel' ? livePixel ?? pixelDoc : undefined;
  const frames = useMemo(() => pixelDoc?.frames ?? [], [pixelDoc]);
  const [pixelFrame, setPixelFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!playing || !pixelDoc || frames.length < 2) return;
    const delay = Math.max(60, Math.round(1000 / Math.max(1, pixelDoc.fps)));
    const timer = window.setInterval(() => {
      setPixelFrame((prev) => (prev + 1) % frames.length);
    }, delay);
    return () => window.clearInterval(timer);
  }, [frames.length, pixelDoc, playing]);

  const activePixelFrame = frames.length > 0 ? frames[Math.min(pixelFrame, frames.length - 1)] : undefined;

  useEffect(() => {
    if (!viewDoc) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = viewDoc.width;
    canvas.height = viewDoc.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const data = renderFrameRgba(viewDoc, activePixelFrame?.id);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), viewDoc.width, viewDoc.height), 0, 0);
  }, [activePixelFrame?.id, viewDoc]);

  const stats = useMemo(
    () => (viewDoc ? frameStats(viewDoc, activePixelFrame?.id) : null),
    [activePixelFrame?.id, viewDoc],
  );

  const handleDownloadSvg = useCallback(() => {
    if (!svgText) return;
    downloadBlob(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }), 'nova-draw.svg');
  }, [svgText]);

  const handleCopySvg = useCallback(() => {
    if (!svgText) return;
    void navigator.clipboard?.writeText(svgText).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }).catch(() => undefined);
  }, [svgText]);

  const handleDownloadPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (blob) downloadBlob(blob, 'nova-draw-pixel.png');
    }, 'image/png');
  }, []);

  const handleDownloadGif = useCallback(() => {
    if (!pixelDoc || frames.length === 0) return;
    const images = frames.map((frame) => new ImageData(
      new Uint8ClampedArray(renderFrameRgba(pixelDoc, frame.id)),
      pixelDoc.width,
      pixelDoc.height,
    ));
    const blob = encodeFramesToGif(images, {
      frameDelayMs: Math.max(20, Math.round(1000 / Math.max(1, pixelDoc.fps))),
      repeat: 0,
    });
    triggerGifDownload(blob, 'nova-draw-pixel.gif');
  }, [frames, pixelDoc]);

  const hasContent = artifact.mode === 'svg'
    ? Boolean(svgText) || Boolean(liveSafe)
    : frames.some((frame) => frame.pixels?.some((value) => value !== 0));

  return (
    <div className={cn('flex min-h-0 flex-col gap-3 rounded-2xl border border-border bg-card p-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">{t('drawAgent.preview')}</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
          {artifact.canvas.width} x {artifact.canvas.height}
        </span>
        {(liveSafe || livePixel) && (
          <span className="animate-pulse rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
            {t('drawAgent.generating')}
          </span>
        )}
        {artifact.mode === 'svg' && svgFrames > 1 && !liveSafe && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
            {t('drawAgent.frames')} {svgFrames}
          </span>
        )}
        {pixelDoc && frames.length > 1 && (
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
            {t('drawAgent.frames')} {frames.length} · {pixelDoc.fps}fps
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {artifact.mode === 'svg' ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={handleCopySvg} disabled={!svgText || Boolean(liveSafe)}>
                <Copy className="size-3.5" />
                {copied ? t('drawAgent.copied') : t('drawAgent.copySvg')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleDownloadSvg} disabled={!svgText || Boolean(liveSafe)}>
                <Download className="size-3.5" />
                {t('drawAgent.exportSvg')}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" size="sm" onClick={handleDownloadPng} disabled={!pixelDoc}>
                <Download className="size-3.5" />
                {t('drawAgent.exportPng')}
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleDownloadGif} disabled={frames.length < 2}>
                <Download className="size-3.5" />
                {t('drawAgent.exportGif')}
              </Button>
            </>
          )}
        </div>
      </div>

      <div
        className="flex min-h-[240px] flex-1 items-center justify-center overflow-auto rounded-xl border border-border/60 p-3"
        style={artifact.mode === 'pixel' ? CHECKER_STYLE : undefined}
      >
        {!hasContent && (
          <div className="max-w-[240px] text-center">
            <p className="text-sm font-medium text-muted-foreground">{t('drawAgent.emptyCanvas')}</p>
            <p className="mt-1 text-xs text-muted-foreground/80">{t('drawAgent.emptyCanvasHint')}</p>
          </div>
        )}
        {artifact.mode === 'svg' && hasContent && (
          <div
            className="w-full max-w-full [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-h-[420px] [&_svg]:w-full"
            dangerouslySetInnerHTML={{ __html: liveSafe || visibleSvg }}
          />
        )}
        {artifact.mode === 'pixel' && viewDoc && (
          <canvas
            ref={canvasRef}
            className="max-h-[420px] w-auto max-w-full"
            style={{ imageRendering: 'pixelated' }}
          />
        )}
      </div>

      {artifact.mode === 'svg' && svgFrames > 1 && !liveSafe && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          {t('drawAgent.frame')}
          <input
            type="range"
            min={0}
            max={svgFrames - 1}
            value={activeSvgFrame}
            onChange={(event) => setSvgFrame(Number(event.target.value))}
            className="h-1 flex-1 accent-primary"
          />
          <span className="tabular-nums">{activeSvgFrame + 1}/{svgFrames}</span>
        </label>
      )}

      {artifact.mode === 'pixel' && pixelDoc && frames.length > 1 && (
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="size-8 shrink-0"
            onClick={() => setPlaying((prev) => !prev)}
            title={playing ? t('drawAgent.pause') : t('drawAgent.play')}
          >
            {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
          </Button>
          <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
            {frames.map((frame, index) => (
              <PixelThumb
                key={frame.id}
                doc={pixelDoc}
                frameId={frame.id}
                active={index === Math.min(pixelFrame, frames.length - 1)}
                label={frame.name || String(index + 1)}
                onClick={() => {
                  setPlaying(false);
                  setPixelFrame(index);
                }}
              />
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {artifact.mode === 'svg' && svgReport && (
          <>
            <span>{t('drawAgent.svgStats')} {svgReport.elements}</span>
            <span>{Math.round(svgReport.bytes / 1024 * 10) / 10} KB</span>
            {!svgReport.ok && (
              <span className="text-amber-600">{t('drawAgent.svgIssues')} {svgReport.issues.filter((issue) => issue.level === 'error').length}</span>
            )}
          </>
        )}
        {stats && (
          <span>{t('drawAgent.pixelStats', { filled: stats.filled, colors: stats.colors.length })}</span>
        )}
      </div>
    </div>
  );
}
