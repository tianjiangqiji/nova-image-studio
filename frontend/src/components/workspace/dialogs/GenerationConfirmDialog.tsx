'use client';

import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useI18n } from '@/lib/i18n';

export interface GenerationConfirmation {
  title: string;
  provider: string;
  model: string;
  count: number;
  parameters: { label: string; value: string }[];
  prompt?: string;
  referenceCount?: number;
  estimatedCost: string | null;
  warning?: string;
}

export function GenerationConfirmDialog({ summary, onConfirm, onCancel }: {
  summary: GenerationConfirmation;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const decided = useRef(false);
  const decide = (action: () => void) => {
    if (decided.current) return;
    decided.current = true;
    action();
  };

  return (
    <Dialog open disablePointerDismissal onOpenChange={open => { if (!open) decide(onCancel); }}>
      <DialogContent
        showCloseButton={false}
        forceRenderBackdrop
        initialFocus={cancelRef}
        overlayClassName="z-[10001] bg-black/40"
        className="z-[10002] flex flex-col gap-0 overflow-hidden p-0 sm:max-w-lg sm:p-0"
      >
        <DialogHeader className="shrink-0 px-5 pt-12 pb-4 text-left sm:pt-5">
          <DialogTitle className="text-lg leading-snug">{summary.title}</DialogTitle>
          <DialogDescription>{t('generationConfirm.description')}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-5">
          <div className="space-y-1 rounded-xl border border-border bg-muted/40 p-4">
            <p className="text-xs font-medium text-muted-foreground">{t('generationConfirm.estimatedCost')}</p>
            {summary.estimatedCost === null
              ? <p className="text-sm font-medium text-foreground">{t('generationConfirm.unknownCost')}</p>
              : <p className="break-words text-xl font-semibold tabular-nums text-primary">{summary.estimatedCost}</p>}
          </div>
          <dl className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{t('generationConfirm.provider')}</dt>
            <dd className="break-words font-medium">{summary.provider}</dd>
            <dt className="text-muted-foreground">{t('generationConfirm.model')}</dt>
            <dd className="break-all font-medium">{summary.model}</dd>
            <dt className="text-muted-foreground">{t('generationConfirm.count')}</dt>
            <dd>{summary.count}</dd>
            {summary.referenceCount !== undefined && <>
              <dt className="text-muted-foreground">{t('generationConfirm.references')}</dt>
              <dd>{summary.referenceCount}</dd>
            </>}
            {summary.parameters.map((parameter, index) => (
              <div key={`${parameter.label}-${index}`} className="contents">
                <dt className="break-words text-muted-foreground">{parameter.label}</dt>
                <dd className="break-words">{parameter.value}</dd>
              </div>
            ))}
          </dl>
          {summary.prompt && <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{t('generationConfirm.prompt')}</p>
            <p className="max-h-32 overflow-y-auto rounded-lg border border-border/70 bg-muted/30 p-3 text-sm leading-relaxed break-words whitespace-pre-wrap">{summary.prompt}</p>
          </div>}
          {summary.warning && <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">{summary.warning}</p>}
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 flex-row px-5 py-3">
          <Button ref={cancelRef} type="button" variant="outline" className="h-11 flex-1 sm:flex-none" onClick={() => decide(onCancel)}>{t('common.cancel')}</Button>
          <Button type="button" className="h-11 flex-1 sm:flex-none" onClick={() => decide(onConfirm)}>{t('generationConfirm.confirm')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
