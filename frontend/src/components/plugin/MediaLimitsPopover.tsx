'use client';

import { Info } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { formatBytes, getMediaConfig } from '@/lib/plugin-media-config';
import type { MediaKind, PluginField } from '@/lib/plugin-schema';

interface MediaLimitsPopoverProps {
  kind: MediaKind;
  field?: PluginField;
  className?: string;
  hint?: string;
}

/**
 * 素材格式/体积说明。用小按钮承载详情而不是把三类限制全写进正文——
 * 参考区本来就挤，铺开写会很乱。
 */
export function MediaLimitsPopover({ kind, className, hint, field }: MediaLimitsPopoverProps) {
  const { t } = useI18n();
  const config = getMediaConfig(kind);

  return (
    <Popover>
      <PopoverTrigger
        title={t('plugins.mediaLimits.triggerTitle', { label: config.label })}
        aria-label={t('plugins.mediaLimits.triggerAria', { label: config.label })}
        className={cn(
          'inline-flex size-4 shrink-0 items-center justify-center rounded text-muted-foreground/70',
          'transition-colors hover:bg-muted hover:text-foreground',
          className,
        )}
      >
        <Info className="size-3" />
      </PopoverTrigger>
      <PopoverContent className="w-64 p-3" align="start">
        <div className="space-y-2 text-[11px] leading-relaxed">
          <p className="text-xs font-medium text-foreground">{t('plugins.mediaLimits.title', { label: config.label })}</p>
          {hint && <p>{hint}</p>}
          <div className="flex flex-wrap gap-1">
            {config.extensions.filter(ext => !field?.extensions || field.extensions.includes(ext)).map(ext => (
              <span key={ext} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                .{ext}
              </span>
            ))}
          </div>
          <p className="text-muted-foreground">
            {t('plugins.mediaLimits.singleFileMax')} <span className="font-medium text-foreground">{formatBytes(Math.min(config.maxBytes, field?.maxBytes ?? Infinity))}</span>
          </p>
          <p className="text-muted-foreground/80">
            {config.compress
              ? t('plugins.mediaLimits.imageCompressHint')
              : t('plugins.mediaLimits.nonImageNoCompress', { label: config.label })}
          </p>
          <p className="text-muted-foreground/80">{t('plugins.mediaLimits.dragDropNote')}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
