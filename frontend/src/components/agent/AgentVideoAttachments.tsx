'use client';

import { useRef } from 'react';
import { FileVideo2, Video, X } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { PendingUpload } from '@/hooks/useAgentChat';

interface AgentVideoAttachmentsProps {
  uploads: PendingUpload[];
  onAddFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  disabled?: boolean;
  space?: boolean;
  previewsOnly?: boolean;
}

export function AgentVideoAttachments({ previewsOnly, uploads, onAddFiles, onRemove, disabled = false, space = false }: AgentVideoAttachmentsProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { locale } = useI18n();
  const english = locale === 'en';
  const label = english ? 'Reference video' : '参考视频';
  const videos = uploads.filter(upload => upload.kind === 'video');

  return (
    <div className={space ? 'contents' : 'flex min-w-0 flex-wrap items-center gap-2'}>
      {!previewsOnly && <>
      <input
        ref={inputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={event => {
          onAddFiles(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        className={space ? 'studio-attach-pill shrink-0 whitespace-nowrap max-md:!h-9' : buttonVariants({ variant: 'ghost', size: 'sm', className: 'gap-1.5 text-muted-foreground' })}
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        title={label}
      >
        <Video className="size-3.5" />{label}
      </button>
      </>}
      {(!space || previewsOnly) && videos.length > 0 && <div className={space ? 'order-last flex w-full min-w-0 flex-wrap items-center gap-2 pt-1' : 'contents'}>
      {videos.map(video => (
        <span key={video.id} className="inline-flex max-w-full items-center gap-2 rounded-md border bg-muted/50 px-2.5 py-1.5 text-xs">
          <FileVideo2 className="size-4 shrink-0 text-muted-foreground" />
          <span className="max-w-48 truncate" title={video.name}>{video.name}</span>
          <span className="shrink-0 text-muted-foreground">
            {video.file.size < 1024 * 1024 ? `${Math.max(1, Math.round(video.file.size / 1024))} KB` : `${(video.file.size / 1024 / 1024).toFixed(1)} MB`}
          </span>
          <button
            type="button"
            aria-label={`${english ? 'Remove video' : '移除视频'} ${video.name}`}
            disabled={disabled}
            onClick={() => onRemove(video.id)}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <X className="size-3.5" />
          </button>
        </span>
      ))}
      </div>}
    </div>
  );
}
