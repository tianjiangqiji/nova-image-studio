'use client';

import { useEffect, useMemo, useState } from 'react';
import { Film, Image as ImageIcon, Loader2, Play, UserRound } from 'lucide-react';
import { resolveStoredImageRef, revokeBlobUrls } from '@/lib/image-downloader';
import { getImageSrc, type StoredJob } from '@/lib/job-store';
import { isActivePluginJob, primaryAsset, type PluginJob } from '@/lib/plugin-job-store';
import { cn } from '@/lib/utils';

interface ProjectMediaThumbnailProps {
  imageJob?: StoredJob;
  pluginJob?: PluginJob;
  kind?: 'image' | 'video' | 'digital-human';
  variant?: 'row' | 'cover';
}

export function ProjectMediaThumbnail({
  imageJob,
  pluginJob,
  kind = imageJob ? 'image' : (pluginJob?.modelLabel?.startsWith('数字人 ·') ? 'digital-human' : 'video'),
  variant = 'row',
}: ProjectMediaThumbnailProps) {
  const rawImageRef = useMemo(() => {
    if (!imageJob) return '';
    return imageJob.images?.[0] || imageJob.imageData || '';
  }, [imageJob]);

  const sig = imageJob ? `${imageJob.id}|${rawImageRef}|${imageJob.status}` : '';
  const [resolved, setResolved] = useState<{ sig: string; src: string }>({ sig: '', src: '' });

  useEffect(() => {
    if (!imageJob || imageJob.status !== 'completed' || !rawImageRef) return;
    let cancelled = false;
    const blobUrls: string[] = [];

    void resolveStoredImageRef(imageJob.id, rawImageRef, 0).then((result) => {
      if (result.blobUrl) blobUrls.push(result.blobUrl);
      if (cancelled) {
        revokeBlobUrls(blobUrls);
        return;
      }
      setResolved({ sig, src: getImageSrc(result.image) });
    });

    return () => {
      cancelled = true;
      revokeBlobUrls(blobUrls);
    };
  }, [imageJob, rawImageRef, sig]);

  const imageSrc = resolved.sig === sig ? resolved.src : '';
  const pluginAsset = pluginJob ? primaryAsset(pluginJob) : undefined;
  const videoUrl = pluginAsset?.url || '';
  const posterUrl = pluginAsset?.posterUrl || '';
  const [videoFailed, setVideoFailed] = useState(false);

  const isPending = Boolean(
    imageJob && (imageJob.status === 'queued' || imageJob.status === '排队中' || imageJob.status === 'processing'),
  ) || Boolean(pluginJob && isActivePluginJob(pluginJob));

  if (variant === 'row') {
    if (imageSrc) {
      return (
        <span className="relative size-6 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted/50">
          <img src={imageSrc} alt="" className="size-full object-cover" />
        </span>
      );
    }
    if (posterUrl) {
      return (
        <span className="relative size-6 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted/50">
          <img src={posterUrl} alt="" className="size-full object-cover" />
          <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
            <Play className="size-2.5 fill-current" />
          </span>
        </span>
      );
    }
    if (videoUrl && !videoFailed) {
      return (
        <span className="relative size-6 shrink-0 overflow-hidden rounded-md border border-border/60 bg-black/80">
          <video
            src={videoUrl}
            muted
            playsInline
            preload="metadata"
            onError={() => setVideoFailed(true)}
            className="size-full object-cover"
          />
          <span className="absolute inset-0 grid place-items-center bg-black/25 text-white">
            <Play className="size-2.5 fill-current" />
          </span>
        </span>
      );
    }

    const FallbackIcon = isPending ? Loader2 : kind === 'image' ? ImageIcon : kind === 'digital-human' ? UserRound : Film;
    return (
      <span className="grid size-6 shrink-0 place-items-center rounded-md border border-border/50 bg-muted/45 text-muted-foreground">
        <FallbackIcon className={cn('size-3.5', isPending && 'animate-spin text-primary')} />
      </span>
    );
  }

  // variant === 'cover' (AllProjectsWorkspace card cover)
  if (imageSrc) {
    return (
      <img
        src={imageSrc}
        alt={imageJob?.prompt || ''}
        className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }
  if (posterUrl) {
    return (
      <>
        <img
          src={posterUrl}
          alt={pluginJob?.prompt || ''}
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        <span className="absolute inset-0 grid place-items-center bg-black/20 text-white">
          <span className="grid size-9 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
            <Play className="size-4 fill-current translate-x-[1px]" />
          </span>
        </span>
      </>
    );
  }
  if (videoUrl && !videoFailed) {
    return (
      <>
        <video
          src={videoUrl}
          muted
          playsInline
          preload="metadata"
          onError={() => setVideoFailed(true)}
          className="size-full object-cover"
        />
        <span className="pointer-events-none absolute inset-0 grid place-items-center bg-black/20 text-white">
          <span className="grid size-9 place-items-center rounded-full bg-black/55 backdrop-blur-sm">
            <Play className="size-4 fill-current translate-x-[1px]" />
          </span>
        </span>
      </>
    );
  }

  const CoverIcon = isPending ? Loader2 : kind === 'image' ? ImageIcon : kind === 'digital-human' ? UserRound : Film;
  return (
    <div className="flex size-full flex-col items-center justify-center gap-1.5 bg-gradient-to-br from-muted/60 via-muted/30 to-background text-muted-foreground">
      <CoverIcon className={cn('size-7 opacity-70', isPending && 'animate-spin text-primary opacity-100')} />
      <span className="text-[11px]">{isPending ? '正在生成...' : '暂无缩略图'}</span>
    </div>
  );
}
