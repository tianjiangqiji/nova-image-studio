'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ImageAnnotationEditor } from '@/components/canvas/components/image-annotation-editor';
import { getModelDisplayName } from '@/lib/model-capabilities';
import { resolveStoredImageRef, revokeBlobUrls } from '@/lib/image-downloader';
import { runImageAction, type ImageActionPayload } from '@/lib/image-actions';
import { getImageSrc, type StoredJob } from '@/lib/job-store';
import { cn } from '@/lib/utils';

export interface StageReferenceOption {
  key: string;
  index: number;
  label: string;
  jobId: string;
  imageRef: string;
  previewSrc?: string;
  selected: boolean;
}

interface ImageStudioStageProps {
  job: StoredJob;
  loadedImages: Set<string>;
  activeIndex: number;
  selectedRefIndices: ReadonlySet<number>;
  checkingServer?: boolean;
  onActiveIndexChange: (index: number) => void;
  onToggleRefIndex: (index: number) => void;
  onRetryDownload?: (job: StoredJob) => void;
  onCheckServerStatus?: (job: StoredJob) => void;
  onRetryJob?: (job: StoredJob) => void;
  onDeleteJob: (jobId: string) => void;
  onNewImage: () => void;
  onApplyAnnotation: (annotatedDataUrl: string, prompt: string) => Promise<void> | void;
  onResolvedImagesChange?: (jobId: string, resolved: string[]) => void;
}

function formatElapsed(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const min = Math.floor(sec / 60);
  const rem = Math.floor(sec % 60);
  return `${min}m ${rem}s`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function ImageStudioStage({
  job,
  loadedImages,
  activeIndex,
  selectedRefIndices,
  checkingServer = false,
  onActiveIndexChange,
  onToggleRefIndex,
  onRetryDownload,
  onCheckServerStatus,
  onRetryJob,
  onDeleteJob,
  onNewImage,
  onApplyAnnotation,
  onResolvedImagesChange,
}: ImageStudioStageProps) {
  const isPending = job.status === 'queued' || job.status === '排队中' || job.status === 'processing';
  const isFailed = job.status === 'failed';
  const isCompleted = job.status === 'completed';

  const rawRefs = useMemo(() => {
    if (job.images && job.images.length > 0) return job.images;
    if (job.imageData) return [job.imageData];
    return [];
  }, [job.imageData, job.images]);

  const rawRefSignature = useMemo(() => `${job.id}|${rawRefs.join('|')}`, [job.id, rawRefs]);
  const [resolvedState, setResolvedState] = useState<{ sig: string; srcs: string[] }>({ sig: '', srcs: [] });

  useEffect(() => {
    if (!isCompleted || rawRefs.length === 0) return;
    let cancelled = false;
    const createdBlobUrls: string[] = [];

    void Promise.all(
      rawRefs.map((ref, idx) => resolveStoredImageRef(job.id, ref, idx)),
    ).then((items) => {
      for (const item of items) {
        if (item.blobUrl) createdBlobUrls.push(item.blobUrl);
      }
      if (cancelled) {
        revokeBlobUrls(createdBlobUrls);
        return;
      }
      const srcs = items.map((item) => getImageSrc(item.image));
      setResolvedState({ sig: rawRefSignature, srcs });
      onResolvedImagesChange?.(job.id, srcs);
    });

    return () => {
      cancelled = true;
      revokeBlobUrls(createdBlobUrls);
    };
  }, [isCompleted, job.id, loadedImages, onResolvedImagesChange, rawRefSignature, rawRefs]);

  const displayImages = resolvedState.sig === rawRefSignature ? resolvedState.srcs : [];
  const totalImages = Math.max(displayImages.length, rawRefs.length);
  const safeIndex = totalImages > 0 ? Math.min(Math.max(activeIndex, 0), totalImages - 1) : 0;
  const currentSrc = displayImages[safeIndex] || '';
  const currentRawRef = rawRefs[safeIndex] || '';

  // Pending 耗时计时器
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!isPending) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [isPending]);
  const createdMs = useMemo(() => {
    const t = Date.parse(job.created_at);
    return Number.isFinite(t) ? t : nowMs;
  }, [job.created_at, nowMs]);

  // 缩放与拖拽平移状态（按 jobId + 图片索引隔离，切换时自动归零）
  const viewKey = `${job.id}:${safeIndex}`;
  const [transform, setTransform] = useState<{ key: string; scale: number; pan: { x: number; y: number } }>({
    key: viewKey,
    scale: 1,
    pan: { x: 0, y: 0 },
  });
  const scale = transform.key === viewKey ? transform.scale : 1;
  const pan = transform.key === viewKey ? transform.pan : { x: 0, y: 0 };
  const [dragging, setDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [annotationOpen, setAnnotationOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const resetView = useCallback(() => {
    setTransform({ key: viewKey, scale: 1, pan: { x: 0, y: 0 } });
  }, [viewKey]);

  const zoomIn = useCallback(() => {
    setTransform((prev) => {
      const currentScale = prev.key === viewKey ? prev.scale : 1;
      const currentPan = prev.key === viewKey ? prev.pan : { x: 0, y: 0 };
      return { key: viewKey, scale: Math.min(6, +(currentScale + 0.35).toFixed(2)), pan: currentPan };
    });
  }, [viewKey]);

  const zoomOut = useCallback(() => {
    setTransform((prev) => {
      const currentScale = prev.key === viewKey ? prev.scale : 1;
      const currentPan = prev.key === viewKey ? prev.pan : { x: 0, y: 0 };
      const next = +(currentScale - 0.35).toFixed(2);
      if (next <= 1) {
        return { key: viewKey, scale: next < 0.5 ? 0.5 : next, pan: { x: 0, y: 0 } };
      }
      return { key: viewKey, scale: next, pan: currentPan };
    });
  }, [viewKey]);

  const prevImage = useCallback(() => {
    if (safeIndex > 0) onActiveIndexChange(safeIndex - 1);
  }, [onActiveIndexChange, safeIndex]);

  const nextImage = useCallback(() => {
    if (safeIndex < totalImages - 1) onActiveIndexChange(safeIndex + 1);
  }, [onActiveIndexChange, safeIndex, totalImages]);

  useEffect(() => {
    if (!isCompleted || totalImages <= 1 || annotationOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableElement(event.target)) return;
      if (event.key === 'ArrowLeft') prevImage();
      if (event.key === 'ArrowRight') nextImage();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [annotationOpen, isCompleted, nextImage, prevImage, totalImages]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!currentSrc || scale <= 1) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragStartRef.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    setTransform((prev) => ({
      key: viewKey,
      scale: prev.key === viewKey ? prev.scale : 1,
      pan: {
        x: start.panX + (event.clientX - start.x),
        y: start.panY + (event.clientY - start.y),
      },
    }));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    dragStartRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!currentSrc) return;
    if (event.deltaY < 0) zoomIn();
    else zoomOut();
  };

  const assetSourceKind = job.mode === 'image-to-image' ? 'image-to-image' : 'text-to-image';
  const buildPayload = (): ImageActionPayload | null => {
    if (!currentSrc) return null;
    return {
      id: `${job.id}-${safeIndex}`,
      name: `yaoxing-image-${safeIndex + 1}`,
      src: currentSrc,
      storedRef: currentRawRef ? { jobId: job.id, imageRef: currentRawRef, imageIndex: safeIndex } : undefined,
      sourceKind: assetSourceKind,
      sourceLabel: getModelDisplayName(job.model),
      sourceRef: job.id,
      prompt: job.prompt,
    };
  };

  const handleQuickAction = async (action: 'copy' | 'download' | 'add-to-assets') => {
    const payload = buildPayload();
    if (!payload || busyAction) return;
    setBusyAction(action);
    try {
      await runImageAction(action, payload);
    } finally {
      setBusyAction(null);
    }
  };

  const modelLabel = getModelDisplayName(job.model);
  const currentSelected = selectedRefIndices.has(safeIndex);

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-[1040px] flex-1 flex-col gap-3 overflow-hidden py-1">
      {/* 顶部任务摘要与操作条 */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/70 bg-card/85 px-3.5 py-2 backdrop-blur-md">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium',
              isPending && 'bg-primary/12 text-primary',
              isCompleted && 'bg-emerald-500/12 text-emerald-500',
              isFailed && 'bg-destructive/12 text-destructive',
            )}
          >
            {isPending && <Loader2 className="size-3 animate-spin" />}
            {isCompleted && <Sparkles className="size-3" />}
            {isFailed && <AlertCircle className="size-3" />}
            {isPending ? (job.status === 'processing' ? '生成中' : '排队中') : isCompleted ? '已完成' : '生成失败'}
          </span>

          <p className="min-w-0 flex-1 truncate text-xs font-medium text-foreground" title={job.prompt}>
            {job.prompt || '未填写提示词'}
          </p>

          <div className="hidden items-center gap-1.5 text-[11px] text-muted-foreground md:flex">
            <span className="rounded-md bg-muted/60 px-2 py-0.5">{modelLabel}</span>
            {job.aspect_ratio && job.aspect_ratio !== 'auto' && (
              <span className="rounded-md bg-muted/60 px-2 py-0.5">{job.aspect_ratio}</span>
            )}
            {job.output_size && job.output_size !== 'auto' && (
              <span className="rounded-md bg-muted/60 px-2 py-0.5">{job.output_size}</span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 px-2.5 text-xs"
            onClick={onNewImage}
          >
            <Plus className="size-3.5" />
            新建作图
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-7 text-muted-foreground hover:text-destructive"
            onClick={() => onDeleteJob(job.id)}
            title="删除该生图记录"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* 主预览舞台 */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/70 bg-muted/20">
        {isPending && (
          <div className="flex flex-1 flex-col items-center justify-center gap-5 p-6 text-center">
            <div className="relative flex size-36 items-center justify-center">
              <div className="absolute inset-0 animate-pulse rounded-3xl bg-gradient-to-tr from-primary/25 via-primary/5 to-sky-400/20 blur-xl" />
              <div className="relative flex size-24 items-center justify-center rounded-3xl border border-primary/30 bg-card/90 shadow-lg">
                <Loader2 className="size-8 animate-spin text-primary" />
              </div>
            </div>

            <div className="max-w-md space-y-2">
              <p className="text-sm font-semibold text-foreground">
                {job.status === 'processing' ? '正在渲染高清画面，请稍候...' : '任务已提交，正在排队调度...'}
              </p>
              <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                {job.prompt}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[11px] text-muted-foreground">
                <span>已用时 {formatElapsed(nowMs - createdMs)}</span>
                <span>·</span>
                <span>{modelLabel}</span>
                {job.imageDownloadProgress && job.imageDownloadProgress.total > 0 && (
                  <>
                    <span>·</span>
                    <span>
                      正在缓存图片 {job.imageDownloadProgress.completed}/{job.imageDownloadProgress.total}
                    </span>
                  </>
                )}
              </div>
            </div>

            {onCheckServerStatus && job.serverTaskId && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 text-xs"
                disabled={checkingServer}
                onClick={() => onCheckServerStatus(job)}
              >
                <RefreshCw className={cn('size-3.5', checkingServer && 'animate-spin')} />
                刷新生成进度
              </Button>
            )}
          </div>
        )}

        {isFailed && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <AlertCircle className="size-6" />
            </div>
            <div className="max-w-md space-y-1.5">
              <p className="text-sm font-semibold text-foreground">生成未能完成</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {job.error || '服务返回异常，你可以一键重新生成。'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onRetryJob && (
                <Button type="button" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => onRetryJob(job)}>
                  <RotateCcw className="size-3.5" />
                  重新生成
                </Button>
              )}
              {onCheckServerStatus && job.serverTaskId && !job.terminal && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                  disabled={checkingServer}
                  onClick={() => onCheckServerStatus(job)}
                >
                  <RefreshCw className={cn('size-3.5', checkingServer && 'animate-spin')} />
                  检查状态
                </Button>
              )}
            </div>
          </div>
        )}

        {isCompleted && (
          <>
            {/* 图片交互画布 */}
            <div
              className={cn(
                'relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-4 select-none',
                scale > 1 && (dragging ? 'cursor-grabbing' : 'cursor-grab'),
              )}
              onWheel={handleWheel}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {currentSrc ? (
                <img
                  src={currentSrc}
                  alt={job.prompt || '生成结果'}
                  draggable={false}
                  style={{
                    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
                    transition: dragging ? 'none' : 'transform 140ms ease-out',
                  }}
                  className="max-h-full max-w-full rounded-xl object-contain shadow-md"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
                  {rawRefs.length > 0 ? (
                    <>
                      <Loader2 className="size-5 animate-spin text-primary" />
                      <span>正在加载高清预览...</span>
                      {onRetryDownload && job.warning && (
                        <Button type="button" size="sm" variant="outline" className="mt-1 h-7 text-xs" onClick={() => onRetryDownload(job)}>
                          重新下载图片
                        </Button>
                      )}
                    </>
                  ) : (
                    <>
                      <ImageIcon className="size-6 opacity-50" />
                      <span>暂无可预览图像</span>
                    </>
                  )}
                </div>
              )}

              {/* 多图左右切换箭头 */}
              {totalImages > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="上一张生成图"
                    disabled={safeIndex === 0}
                    onClick={prevImage}
                    className="absolute left-3 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-sm backdrop-blur-md transition hover:bg-background disabled:pointer-events-none disabled:opacity-35"
                  >
                    <ChevronLeft className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="下一张生成图"
                    disabled={safeIndex >= totalImages - 1}
                    onClick={nextImage}
                    className="absolute right-3 top-1/2 z-10 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-background/85 text-foreground shadow-sm backdrop-blur-md transition hover:bg-background disabled:pointer-events-none disabled:opacity-35"
                  >
                    <ChevronRight className="size-4" />
                  </button>
                </>
              )}

              {/* 悬浮缩放与操作工具条 */}
              {currentSrc && (
                <div className="absolute right-3 top-3 z-10 flex flex-wrap items-center gap-1 rounded-xl border border-border/70 bg-background/85 p-1 shadow-sm backdrop-blur-md">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={zoomOut}
                    title="缩小"
                  >
                    <ZoomOut className="size-3.5" />
                  </Button>
                  <button
                    type="button"
                    onClick={resetView}
                    title="重置缩放与位置"
                    className="min-w-[44px] rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                  >
                    {Math.round(scale * 100)}%
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    onClick={zoomIn}
                    title="放大"
                  >
                    <ZoomIn className="size-3.5" />
                  </Button>

                  <span className="mx-0.5 h-4 w-px bg-border/70" />

                  <Button
                    type="button"
                    variant={currentSelected ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() => onToggleRefIndex(safeIndex)}
                    title="切换是否将此图预选为下方继续创作的参考图"
                  >
                    <Layers className={cn('size-3.5', currentSelected && 'text-primary')} />
                    {currentSelected ? '已选参考' : '设为参考'}
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-[11px]"
                    onClick={() => setAnnotationOpen(true)}
                  >
                    <Pencil className="size-3.5" />
                    画笔编辑
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    disabled={busyAction !== null}
                    onClick={() => void handleQuickAction('copy')}
                    title="复制图片"
                  >
                    <Copy className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    disabled={busyAction !== null}
                    onClick={() => void handleQuickAction('add-to-assets')}
                    title="保存到素材库"
                  >
                    <BookmarkPlus className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7"
                    disabled={busyAction !== null}
                    onClick={() => void handleQuickAction('download')}
                    title="下载原图"
                  >
                    <Download className="size-3.5" />
                  </Button>
                </div>
              )}
            </div>

            {/* 多图缩略图与快捷多选参考条 */}
            {totalImages > 1 && (
              <div className="flex shrink-0 items-center justify-center gap-2 overflow-x-auto border-t border-border/60 bg-background/70 px-3 py-2 backdrop-blur-sm">
                <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                  {safeIndex + 1} / {totalImages}
                </span>
                <div className="flex items-center gap-2">
                  {Array.from({ length: totalImages }, (_, idx) => {
                    const thumbSrc = displayImages[idx];
                    const isActive = idx === safeIndex;
                    const isChecked = selectedRefIndices.has(idx);
                    return (
                      <div key={idx} className="relative shrink-0">
                        <button
                          type="button"
                          onClick={() => onActiveIndexChange(idx)}
                          className={cn(
                            'relative block size-12 overflow-hidden rounded-lg border-2 transition',
                            isActive
                              ? 'border-primary ring-2 ring-primary/25'
                              : 'border-border/70 opacity-75 hover:opacity-100',
                          )}
                          title={`查看第 ${idx + 1} 张`}
                        >
                          {thumbSrc ? (
                            <img src={thumbSrc} alt={`生成图 ${idx + 1}`} className="size-full object-cover" />
                          ) : (
                            <span className="grid size-full place-items-center bg-muted text-[10px] text-muted-foreground">
                              {idx + 1}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          aria-label={`选择第 ${idx + 1} 张作为参考图`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onToggleRefIndex(idx);
                          }}
                          className={cn(
                            'absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full border text-[9px] shadow-xs transition',
                            isChecked
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-transparent hover:border-primary/60',
                          )}
                          title={isChecked ? '点击取消作为参考图' : '点击选作参考图（支持多选）'}
                        >
                          <Check className="size-2.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {job.warning && onRetryDownload && (
              <div className="flex shrink-0 items-center justify-between gap-2 border-t border-amber-500/25 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-600 dark:text-amber-300">
                <span className="truncate">{job.warning}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 shrink-0 px-2 text-[11px]"
                  onClick={() => onRetryDownload(job)}
                >
                  缓存到本地
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {annotationOpen && currentSrc && (
        <ImageAnnotationEditor
          src={currentSrc}
          title={job.prompt}
          onClose={() => setAnnotationOpen(false)}
          onSubmit={async (annotatedDataUrl, annotationPrompt) => {
            setAnnotationOpen(false);
            await onApplyAnnotation(annotatedDataUrl, annotationPrompt);
          }}
        />
      )}
    </section>
  );
}
