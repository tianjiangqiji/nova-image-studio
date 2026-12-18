'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookmarkPlus, ChevronLeft, ChevronRight, Copy, Download, ImageIcon, ImageOff, ImagePlus, LoaderCircle, Maximize, Plus, RefreshCw, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { runImageAction, type ImageActionPayload } from '@/lib/image-actions';
import { resolveStoredImageRef, revokeBlobUrls } from '@/lib/image-downloader';
import { getImageSrc, type StoredJob } from '@/lib/job-store';
import { getModelDisplayName, getOutputSizeLabel } from '@/lib/model-capabilities';
import { useI18n } from '@/lib/i18n';
import { HistoryImagePreview } from './results/HistoryImagePreview';

type Props = {
  job: StoredJob;
  checking: boolean;
  onClose: () => void;
  onCancel: () => void;
  onReuse: () => void;
  onCheck: (job: StoredJob) => Promise<void>;
  onRetryDownload: (job: StoredJob) => Promise<void>;
};

export function SpaceImageStage({ job, onClose, onReuse, onCheck, checking, onCancel, onRetryDownload }: Props) {
  const { t, locale } = useI18n();
  const english = locale === 'en';
  const [preview, setPreview] = useState(false);
  const [index, setIndex] = useState(0);
  const [resolved, setResolved] = useState<{ jobId: string; sources: string[]; images: string[] }>();
  const [loadedImages, setLoadedImages] = useState<Set<string>>(new Set());
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [retrying, setRetrying] = useState(false);
  const [revision, setRevision] = useState(0);
  const sources = useMemo(() => job.images?.length ? job.images : (job.imageData ? [job.imageData] : []), [job.images, job.imageData]);
  const images = resolved?.jobId === job.id && resolved.sources === sources ? resolved.images : [];
  const payloads = sources.map((imageRef, imageIndex): ImageActionPayload => ({
    id: `${job.id}-${imageIndex}`,
    name: `nova-image-${job.id.slice(0, 8)}${sources.length > 1 ? `-${imageIndex + 1}` : ''}`,
    sourceKind: job.mode === 'image-to-image' ? 'image-to-image' : 'text-to-image',
    sourceLabel: job.mode === 'image-to-image' ? t('results.sourceI2i') : t('results.sourceT2i'),
    sourceRef: `${job.id}:${imageIndex}`,
    storedRef: { jobId: job.id, imageRef, imageIndex },
    prompt: job.prompt,
  }));

  useEffect(() => {
    if (!sources.length) return;
    let disposed = false;
    let urls: string[] = [];
    void Promise.all(sources.map((image, imageIndex) =>
      resolveStoredImageRef(job.id, image, imageIndex).catch(() => ({ image, blobUrl: undefined })),
    )).then(result => {
      const blobUrls = result.flatMap(item => item.blobUrl ? [item.blobUrl] : []);
      if (disposed) return revokeBlobUrls(blobUrls);
      urls = blobUrls;
      setResolved({ jobId: job.id, sources, images: result.map(item => item.image ? getImageSrc(item.image) : '') });
    });
    return () => {
      disposed = true;
      revokeBlobUrls(urls);
    };
  }, [job.id, sources, revision]);

  const selectedIndex = Math.min(index, Math.max(0, sources.length - 1));
  const src = images[selectedIndex];
  const available = !!src && !failedImages.has(src);
  const pending = job.status !== 'failed' && job.status !== 'completed';
  const resolving = sources.length > 0 && images.length === 0;
  const progress = job.imageDownloadProgress;
  const downloading = !!progress?.items.some(item => item.status === 'pending' || item.status === 'downloading');
  const remote = sources.some(image => image.startsWith('URL:') || image.startsWith('MULTI_URL:'));
  const previewEntries = images.flatMap((image, position) =>
    image && !failedImages.has(image) ? [{ image, position, payload: payloads[position] }] : [],
  );
  const previewIndex = previewEntries.findIndex(entry => entry.position === selectedIndex);

  const retryDownload = async () => {
    if (retrying || downloading) return;
    setRetrying(true);
    try {
      await onRetryDownload(job);
    } finally {
      setFailedImages(new Set());
      setLoadedImages(new Set());
      setRevision(previous => previous + 1);
      setRetrying(false);
    }
  };

  return (
    <section className="space-stage" aria-label={english ? 'Image preview' : '图片预览'}>
      <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-border/70 bg-card/85 px-3.5 py-2 backdrop-blur-md">
        <ImageIcon className="size-4 shrink-0 text-primary" />
        <span className="truncate text-xs font-medium" title={job.prompt}>{job.prompt || (english ? 'Image generation' : '图片生成')}</span>
        <span className="hidden shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] text-muted-foreground sm:inline">{getModelDisplayName(job.model)} · {job.custom_size || getOutputSizeLabel(job.output_size)}</span>
        <Button variant="outline" size="sm" onClick={onClose} className="ml-auto shrink-0 rounded-full text-xs"><Plus />{english ? 'New image' : '新建图片'}</Button>
      </div>
      <div className="space-stage-view">
        {available ? (
          <>
            <button type="button" className="h-full w-full cursor-zoom-in" aria-label={english ? 'Enlarge image' : '放大图片'} onClick={() => setPreview(true)}>
              <img key={src} src={src} alt={job.prompt || t('results.generatedImage')}
                onLoad={() => setLoadedImages(previous => new Set(previous).add(src))}
                onError={() => setFailedImages(previous => new Set(previous).add(src))} />
            </button>
            {!loadedImages.has(src) && (
              <div role="status" aria-label={english ? 'Loading image' : '正在加载图片'} className="pointer-events-none absolute inset-0 grid place-items-center text-muted-foreground">
                <LoaderCircle className="size-5 animate-spin" />
              </div>
            )}
          </>
        ) : (
          <div className="flex max-w-md flex-col items-center gap-2 px-5 text-center text-sm text-muted-foreground" role="status">
            {pending || resolving || downloading ? <LoaderCircle className="animate-spin" /> : <ImageOff />}
            <span className="line-clamp-4 break-all">{resolving
              ? (english ? 'Loading image…' : '正在加载图片')
              : downloading ? t('results.fetchingImages')
                : pending ? (job.status === 'processing' ? t('results.statusGenerating') : t('results.statusQueued'))
                  : job.error || (english ? 'Image unavailable. Reuse the parameters to generate again.' : '图片暂时无法读取，可以复用参数重新生成')}</span>
          </div>
        )}
        {sources.length > 1 && <>
          <button type="button" className="space-step left-2" aria-label={english ? 'Previous image' : '上一张'} onClick={() => setIndex((selectedIndex + sources.length - 1) % sources.length)}><ChevronLeft /></button>
          <button type="button" className="space-step right-2" aria-label={english ? 'Next image' : '下一张'} onClick={() => setIndex((selectedIndex + 1) % sources.length)}><ChevronRight /></button>
        </>}
      </div>
      {images.length > 1 && <div className="flex shrink-0 items-center justify-center gap-2 overflow-x-auto">
        {images.map((image, position) => <button key={position} type="button" aria-pressed={selectedIndex === position}
          aria-label={t('results.generatedImageIndex', { index: position + 1 })} onClick={() => setIndex(position)}
          className="size-11 shrink-0 overflow-hidden rounded-lg border-2 border-transparent opacity-65 hover:opacity-100 aria-pressed:border-primary aria-pressed:opacity-100">
          {image && !failedImages.has(image)
            ? <img alt="" src={image} className="size-full object-cover" onError={() => setFailedImages(previous => new Set(previous).add(image))} />
            : <ImageOff className="m-auto size-4 text-muted-foreground" />}
        </button>)}
      </div>}
      {job.warning && <p className="text-center text-xs text-muted-foreground">{job.warning}</p>}
      <div className="mx-auto flex max-w-full shrink-0 items-center gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-card/90 px-2 py-1">
        {sources.length > 1 && <span className="mr-2 shrink-0 text-xs tabular-nums">{selectedIndex + 1} / {sources.length}</span>}
        {progress && downloading && <span className="shrink-0 text-xs">{t('results.fetchingImages')} {progress.completed}/{progress.total}</span>}
        {available && <>
          <Button size="icon-sm" variant="ghost" aria-label={english ? 'Fullscreen preview' : '全屏查看'} title={t('results.viewLarge')} onClick={() => setPreview(true)}><Maximize /></Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('results.copyImage')} title={t('results.copyImage')} onClick={() => void runImageAction('copy', payloads[selectedIndex])}><Copy /></Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('results.addToAssets')} title={t('results.addToAssets')} onClick={() => void runImageAction('add-to-assets', payloads[selectedIndex])}><BookmarkPlus /></Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('results.downloadImage')} title={t('results.downloadImage')} onClick={() => void runImageAction('download', payloads[selectedIndex])}><Download /></Button>
          <Button size="icon-sm" variant="ghost" aria-label={t('results.useAsReference')} title={t('results.useAsReference')} onClick={() => void runImageAction('use-as-reference', payloads[selectedIndex])}><ImagePlus /></Button>
        </>}
        {remote && <Button size="sm" variant="ghost" disabled={retrying || downloading} onClick={() => void retryDownload()}><RefreshCw className={retrying ? 'animate-spin' : undefined} />{english ? 'Retry fetch' : '重新取回'}</Button>}
        {job.serverTaskId && (pending || (job.status === 'failed' && !job.terminal)) && (
          <Button size="sm" variant="ghost" disabled={checking} onClick={() => void onCheck(job)}><RefreshCw className={checking ? 'animate-spin' : undefined} />{t('results.checkProgress')}</Button>
        )}
        {pending ? <Button size="sm" variant="ghost" onClick={onCancel}><X />{t('common.cancel')}</Button>
          : <Button size="sm" variant="ghost" onClick={onReuse}><RotateCcw />{english ? 'Reuse parameters' : '复用参数'}</Button>}
      </div>
      {preview && previewIndex >= 0 && createPortal(
        <HistoryImagePreview key={`${job.id}:${revision}:${previewEntries.length}`} images={previewEntries.map(entry => entry.image)} actionPayloads={previewEntries.map(entry => entry.payload)}
          alt={job.prompt} initialIndex={previewIndex} onIndexChange={position => setIndex(previewEntries[position].position)} onClose={() => setPreview(false)} />,
        document.body,
      )}
    </section>
  );
}
