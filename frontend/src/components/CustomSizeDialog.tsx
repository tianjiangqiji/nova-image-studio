'use client';

import { useEffect, useMemo, useState } from 'react';
import { Maximize } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { CUSTOM_IMAGE_SIZE_LIMITS, normalizeCustomImageSize } from '@/lib/model-capabilities';
import { getIntlLocale, useI18n } from '@/lib/i18n';

interface CustomSizeDialogProps {
  open: boolean;
  value?: string;
  maxSide: number;
  onOpenChange: (open: boolean) => void;
  onApply: (size: string) => void;
}

function parseSize(size?: string): { width: string; height: string } {
  const match = String(size || '').match(/^\s*(\d+)\s*[xX×]\s*(\d+)\s*$/);
  return {
    width: match?.[1] || '1024',
    height: match?.[2] || '1024',
  };
}

export function CustomSizeDialog({ open, value, maxSide, onOpenChange, onApply }: CustomSizeDialogProps) {
  const { locale, t } = useI18n();
  const intlLocale = getIntlLocale(locale);
  const parsed = parseSize(value);
  const [width, setWidth] = useState(parsed.width);
  const [height, setHeight] = useState(parsed.height);

  useEffect(() => {
    if (!open) return;
    const next = parseSize(value);
    queueMicrotask(() => {
      setWidth(next.width);
      setHeight(next.height);
    });
  }, [open, value]);

  const normalizedSize = useMemo(
    () => normalizeCustomImageSize(`${width}x${height}`, maxSide),
    [width, height, maxSide]
  );

  const handleApply = () => {
    if (!normalizedSize) return;
    onApply(normalizedSize);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('customSize.title')}</DialogTitle>
          <DialogDescription>
            {t('customSize.description', {
              maxSide,
              minPixels: CUSTOM_IMAGE_SIZE_LIMITS.minPixels.toLocaleString(intlLocale),
              maxPixels: CUSTOM_IMAGE_SIZE_LIMITS.maxPixels.toLocaleString(intlLocale),
            })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
            <label className="space-y-1.5">
              <span className="text-xs text-muted-foreground">{t('customSize.width')}</span>
              <Input
                type="number"
                min={16}
                max={maxSide}
                step={16}
                value={width}
                onChange={event => setWidth(event.target.value)}
              />
            </label>
            <span className="pb-2 text-sm text-muted-foreground">×</span>
            <label className="space-y-1.5">
              <span className="text-xs text-muted-foreground">{t('customSize.height')}</span>
              <Input
                type="number"
                min={16}
                max={maxSide}
                step={16}
                value={height}
                onChange={event => setHeight(event.target.value)}
              />
            </label>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2">
            <Maximize className="h-4 w-4 text-muted-foreground" />
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">{t('customSize.willUse')}</div>
              <div className="font-mono text-sm font-medium">
                {normalizedSize || t('customSize.invalid')}
              </div>
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button onClick={handleApply} disabled={!normalizedSize}>
            {t('common.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
