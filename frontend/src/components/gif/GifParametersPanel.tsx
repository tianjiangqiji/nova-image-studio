'use client';

import {
  ArrowUp,
  CloudUpload,
  Info,
  Link,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { Button, buttonVariants } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { getNativeGifParamsError, MAX_NATIVE_GIF_FRAME_COUNT, MAX_NATIVE_GIF_FRAME_DURATION_MS, MIN_NATIVE_GIF_FRAME_COUNT, MIN_NATIVE_GIF_FRAME_DURATION_MS } from '@/lib/native-gif';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { AttachmentChips } from '@/components/AttachmentChips';
import { GptImageAdvancedParamsControl } from '@/components/GptImageAdvancedParamsControl';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import {
  GIF_MAX_REF_IMAGES,
  type GifModel,
} from '@/lib/gif-job-store';
import type { RefImageData } from '@/lib/job-store';
import { supportsNativeImageOutput, supportsGptImageAdvancedParams, type GptImageAdvancedParams } from '@/lib/model-capabilities';

export interface GifUploadedRef extends RefImageData {
  preview: string;
  badge?: string;
}

export interface GifParametersPanelProps {
  nativeGif: boolean;
  gifFrameCount: number;
  onGifFrameCountChange: (value: number) => void;
  gifFrameDurationMs: number;
  onGifFrameDurationMsChange: (value: number) => void;
  onNativeGifChange: (value: boolean) => void;
  prompt: string;
  onPromptChange: (value: string) => void;
  model: GifModel;
  modelOptions: { value: GifModel; label: string }[];
  modelPopoverOpen: boolean;
  onModelPopoverOpenChange: (open: boolean) => void;
  onModelChange: (value: GifModel) => void;
  gptImageAdvancedParams: GptImageAdvancedParams;
  onGptImageAdvancedParamsChange: (value: GptImageAdvancedParams) => void;
  closedLoop: boolean;
  onClosedLoopToggle: (value: boolean) => void;
  refFiles: GifUploadedRef[];
  onRemoveRef: (id: string) => void;
  maxedOut: boolean;
  isDragOver: boolean;
  uploading: boolean;
  uploadError: string | null;
  onDrop: (event: React.DragEvent) => void;
  onDragOver: (event: React.DragEvent) => void;
  onDragLeave: () => void;
  onFileSelect: (event: React.ChangeEvent<HTMLInputElement>) => void;
  disabled: boolean;
  generating: boolean;
  canSubmit: boolean;
  onSubmit: () => void;
  onConfigureApiKey: () => void;
  onOptimize: () => void;
  onClear: () => void;
}

function formatModelLabel(model: GifModel, modelOptions: { value: GifModel; label: string }[]): string {
  return modelOptions.find(option => option.value === model)?.label || model;
}

export function GifParametersPanel(props: GifParametersPanelProps) {
  const { t } = useI18n();
  const nativeParamsError = props.nativeGif
    ? getNativeGifParamsError(props.gifFrameCount, props.gifFrameDurationMs) : undefined;

  if (props.disabled) {
    return (
      <div className="flex min-h-72 flex-col items-center justify-center gap-4 rounded-xl border border-border bg-muted/40 px-4 py-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Info className="h-5 w-5" />
        </div>
        <div className="max-w-md">
          <p className="text-base font-medium text-foreground">{t('reversePrompt.needKeyTitle')}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('gif.needKeyDesc')}
          </p>
        </div>
        <Button onClick={props.onConfigureApiKey}>{t('reversePrompt.configureBtn')}</Button>
      </div>
    );
  }

  if (props.modelOptions.length === 0) {
    return (
      <div className="flex min-h-72 flex-col items-center justify-center gap-4 rounded-xl border border-border bg-muted/40 px-4 py-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Info className="h-5 w-5" />
        </div>
        <div className="max-w-md">
          <p className="text-base font-medium text-foreground">{t('gif.noModelTitle')}</p>
          <p className="mt-2 text-sm text-muted-foreground">
            {t('gif.noModelDesc')}
          </p>
        </div>
        <Button onClick={props.onConfigureApiKey}>{t('gif.openSettingsBtn')}</Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col rounded-xl border border-border bg-muted/50 shadow-md md:h-[calc(100vh-400px)]">
      <div className="min-h-0 md:flex-1 md:overflow-y-auto">
        {props.nativeGif ? <p className="p-4 text-sm text-muted-foreground">{t('gif.nativeNoRefHint')}</p> : <div className="p-4">
          <div
            onDrop={props.onDrop}
            onDragOver={props.onDragOver}
            onDragLeave={props.onDragLeave}
            className={cn(
              'relative overflow-hidden rounded-xl border-2 border-dashed px-6 py-8 text-center transition-all',
              props.maxedOut
                ? 'cursor-not-allowed border-border bg-muted/40 text-muted-foreground'
                : props.isDragOver
                  ? 'border-primary bg-primary/20'
                  : 'cursor-pointer border-primary/30 bg-primary/5 hover:border-primary/50 hover:bg-primary/10',
            )}
          >
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={props.uploading || props.maxedOut}
              onChange={props.onFileSelect}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
              style={{ fontSize: 0 }}
            />
            <CloudUpload className={cn('mx-auto mb-1 h-6 w-6', props.isDragOver ? 'text-primary' : 'text-muted-foreground')} />
            <p className="text-sm font-medium">
              {props.uploading
                ? t('reversePrompt.uploadReading')
                : props.maxedOut
                  ? t('gif.maxRefsReached', { max: GIF_MAX_REF_IMAGES })
                  : props.isDragOver
                    ? t('gif.dropRefHere')
                    : t('gif.dropRefOptional')}
            </p>
            <p className="text-xs text-muted-foreground">{t('gif.refCountHint', { max: GIF_MAX_REF_IMAGES, count: props.refFiles.length })}</p>
          </div>
        </div>}

        {!props.nativeGif && props.refFiles.length > 0 && (
          <div className="px-4 pb-2">
            <AttachmentChips
              files={props.refFiles}
              onRemove={props.onRemoveRef}
              sourceKind="gif"
              sourceLabel={t('gif.refSourceLabel')}
              prompt={props.prompt}
            />
          </div>
        )}

        <Textarea
          value={props.prompt}
          onChange={event => props.onPromptChange(event.target.value)}
          placeholder={t('gif.promptPlaceholder')}
          rows={3}
          className="resize-none rounded-none border-0 bg-transparent placeholder:text-placeholder focus-visible:border-0 focus-visible:ring-0"
        />

        {!props.nativeGif && props.uploadError && (
          <div className="px-4 pb-3">
            <p className="text-sm text-destructive">{props.uploadError}</p>
          </div>
        )}
      </div>

      <div className="flex-none border-t border-border/50 px-4 py-3">
        <div role="group" aria-label={t('gif.toolbarAria')} className="flex flex-wrap items-center gap-1.5">
          <Popover open={props.modelPopoverOpen} onOpenChange={props.onModelPopoverOpenChange}>
            <PopoverTrigger
              className={cn(buttonVariants({ variant: 'outline', size: 'xs' }), 'max-w-full min-w-0 gap-1')}
              title={formatModelLabel(props.model, props.modelOptions) || t('gif.modelTitle')}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="min-w-0 truncate text-[11px]">{formatModelLabel(props.model, props.modelOptions)}</span>
            </PopoverTrigger>
            <PopoverContent className="max-h-72 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto p-1" align="start">
              {props.modelOptions.map(option => (
                <button
                  key={option.value}
                  type="button"
                  title={option.label}
                  onClick={() => {
                    props.onModelChange(option.value);
                    props.onModelPopoverOpenChange(false);
                  }}
                  className={cn(
                    'w-full truncate rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted',
                    props.model === option.value && 'bg-muted font-medium',
                  )}
                >
                  {option.label}
                </button>
              ))}
              <p className="px-2.5 py-1 text-[11px] text-muted-foreground">{t('gif.modelSupportHint')}</p>
            </PopoverContent>
          </Popover>

          {supportsGptImageAdvancedParams(props.model) && (
            <GptImageAdvancedParamsControl
              model={props.model}
              value={props.gptImageAdvancedParams}
              onChange={props.onGptImageAdvancedParamsChange}
              variant="outline"
              size="xs"
            />
          )}

          {supportsNativeImageOutput(props.model) && (
            <label className="flex h-6 cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-[11px] text-foreground">
              <Switch size="sm" variant="neutral" checked={props.nativeGif} onCheckedChange={props.onNativeGifChange} disabled={props.generating} aria-label={t('gif.nativeGifAria')} />
              {t('gif.nativeGifLabel')}
            </label>
          )}

          {props.nativeGif && (
            <div role="group" aria-label={t('gif.nativeParamsAria')} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <label className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
                {t('gif.frameCountLabel')}
                <Input type="number" min={MIN_NATIVE_GIF_FRAME_COUNT} max={MAX_NATIVE_GIF_FRAME_COUNT} step={1} aria-label={t('gif.frameCountAria')}
                  aria-invalid={Boolean(nativeParamsError)}
                  value={Number.isFinite(props.gifFrameCount) ? props.gifFrameCount : ''}
                  onChange={event => props.onGifFrameCountChange(event.target.valueAsNumber)}
                  disabled={props.generating} className="h-6 w-16 rounded-md px-1.5 py-0 text-xs text-foreground md:text-xs" />
              </label>
              <label className="flex items-center gap-1.5 whitespace-nowrap text-[11px] text-muted-foreground">
                {t('gif.frameDurationLabel')}
                <Input type="number" min={MIN_NATIVE_GIF_FRAME_DURATION_MS} max={MAX_NATIVE_GIF_FRAME_DURATION_MS} step={10} aria-label={t('gif.frameDurationAria')}
                  aria-invalid={Boolean(nativeParamsError)}
                  value={Number.isFinite(props.gifFrameDurationMs) ? props.gifFrameDurationMs : ''}
                  onChange={event => props.onGifFrameDurationMsChange(event.target.valueAsNumber)}
                  disabled={props.generating} className="h-6 w-20 rounded-md px-1.5 py-0 text-xs text-foreground md:text-xs" />
                {t('gif.msUnit')}
              </label>
            </div>
          )}

          <button
            type="button"
            onClick={() => props.onClosedLoopToggle(!props.closedLoop)}
            className={cn(
              buttonVariants({ variant: 'outline', size: 'xs' }),
              'gap-1',
              props.closedLoop ? 'border-primary text-primary' : '',
            )}
            title={props.nativeGif ? t('gif.closedLoopTitleNative') : t('gif.closedLoopTitleGrid')}
          >
            <Link className="h-3 w-3" />
            <span className="text-[11px]">{t('gif.closedLoopBtn')}</span>
          </button>

          <div className="ml-auto flex justify-end gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={props.onOptimize}
              disabled={!props.canSubmit || Boolean(nativeParamsError)}
              title={t('imageGen.optimizePromptTitle')}
            >
              <Sparkles className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={props.onClear}
              disabled={!props.prompt.trim() && props.refFiles.length === 0}
              title={t('gif.clearPromptAndImages')}
            >
              <X className="h-4 w-4" />
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={props.onSubmit}
              disabled={!props.canSubmit || Boolean(nativeParamsError)}
              className="gap-1"
            >
              {props.generating
                ? <Loader2 className="h-4 w-4 animate-spin" />
                : <ArrowUp className="h-4 w-4" />}
              <span>{props.nativeGif ? t('gif.generateNativeBtn') : t('gif.generateGridBtn')}</span>
            </Button>
          </div>
        </div>
        {nativeParamsError && <p role="alert" className="mt-2 text-xs text-destructive">{nativeParamsError}</p>}
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {props.nativeGif
            ? t('gif.nativeParamsHint')
            : t('gif.gridParamsHint')}
        </p>
      </div>
    </div>
  );
}
