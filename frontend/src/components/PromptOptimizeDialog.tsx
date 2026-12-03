'use client';

import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';

interface PromptOptimizeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  originalPrompt: string;
  optimizedPrompt: string;
  loading: boolean;
  error: string | null;
  onAccept: () => void;
  onCancel: () => void;
}

export function PromptOptimizeDialog({
  open,
  onOpenChange,
  originalPrompt,
  optimizedPrompt,
  loading,
  error,
  onAccept,
  onCancel,
}: PromptOptimizeDialogProps) {
  const { t } = useI18n();
  const handleCancel = () => {
    onCancel();
    onOpenChange(false);
  };

  const handleAccept = () => {
    onAccept();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => {
      if (!nextOpen) handleCancel();
      onOpenChange(nextOpen);
    }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {t('promptDialogs.optimizeTitle')}
            {loading && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
          </DialogTitle>
        </DialogHeader>

        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* 原始提示词 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t('promptDialogs.originalPrompt')}</span>
            <div className="min-h-[120px] max-h-[300px] overflow-y-auto rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-sm leading-relaxed text-foreground/80 whitespace-pre-wrap">
              {originalPrompt || <span className="text-muted-foreground italic">{t('promptDialogs.emptyPromptPlaceholder')}</span>}
            </div>
          </div>

          {/* 优化后提示词 */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-primary">{t('promptDialogs.optimizedPrompt')}</span>
            <div className={cn(
              'min-h-[120px] max-h-[300px] overflow-y-auto rounded-lg border px-3 py-2.5 text-sm leading-relaxed whitespace-pre-wrap',
              loading
                ? 'border-primary/30 bg-primary/5'
                : optimizedPrompt
                  ? 'border-primary/30 bg-card'
                  : 'border-border bg-muted/20',
            )}>
              {loading && !optimizedPrompt ? (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t('promptDialogs.optimizing')}
                </span>
              ) : optimizedPrompt ? (
                <>
                  {optimizedPrompt}
                  {loading && <span className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 animate-pulse bg-primary/70" />}
                </>
              ) : (
                <span className="text-muted-foreground italic">{t('promptDialogs.waitingOptimize')}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button variant="ghost" onClick={handleCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={handleAccept}
            disabled={loading || !optimizedPrompt || !!error}
          >
            {t('promptDialogs.acceptOptimize')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}