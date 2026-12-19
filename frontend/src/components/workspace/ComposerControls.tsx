'use client';

import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { ChevronDown, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

function subscribeWidth(notify: () => void) {
  window.addEventListener('resize', notify);
  return () => window.removeEventListener('resize', notify);
}

function useMobileComposer() {
  return useSyncExternalStore(subscribeWidth, () => window.innerWidth < 768, () => true);
}

export function ComposerReferences({ children, count, previews }: {
  children: ReactNode;
  count: number;
  previews: ReactNode;
}) {
  const { locale } = useI18n();
  const mobile = useMobileComposer();
  const [showPreviews, setShowPreviews] = useState<boolean>();
  const expanded = showPreviews ?? !mobile;
  const id = useId();
  if (!count && showPreviews !== undefined) setShowPreviews(undefined);

  return (
    <div className="studio-references">
      <div className="studio-reference-row">
        {children}
        {count > 0 && (
          <button type="button" aria-expanded={expanded} aria-controls={id}
            aria-label={locale === 'en' ? `${expanded ? 'Collapse' : 'Expand'} references (${count})` : `${expanded ? '收起' : '展开'}参考素材（${count}）`}
            title={locale === 'en' ? 'References' : expanded ? '收起参考素材' : '查看和移除参考素材'}
            onClick={() => setShowPreviews(!expanded)}
            className="studio-reference-toggle">
            <ChevronDown className={cn('size-4 transition-transform', expanded && 'rotate-180')} />
          </button>
        )}
      </div>
      {expanded && count > 0 && (
        <div id={id} className="mt-2 max-h-48 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:thin]">
          {previews}
        </div>
      )}
    </div>
  );
}

export function ComposerModelPicker({ title, label, open, onOpenChange, disabled, children, wide }: {
  title: string;
  label: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  disabled?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const { locale } = useI18n();
  const mobile = useMobileComposer();
  const trigger = (
    <>
      <Sparkles className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
    </>
  );
  if (!mobile) return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger className="studio-model-trigger inline-flex h-8 max-w-72 items-center gap-1.5 rounded-lg border px-2 text-xs" title={title} disabled={disabled}>{trigger}</PopoverTrigger>
      <PopoverContent align="start" collisionPadding={8}
        className={cn('flex max-h-[var(--radix-popover-content-available-height)] w-[22rem] flex-col overflow-hidden rounded-2xl p-0 shadow-xl', wide && 'w-[30rem]')}>
        {children}
      </PopoverContent>
    </Popover>
  );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger className="studio-model-trigger inline-flex h-8 max-w-72 items-center gap-1.5 rounded-lg border px-2 text-xs" title={title} disabled={disabled}>{trigger}</DialogTrigger>
      <DialogContent className="studio-composer-window" overlayClassName="bg-black/45 backdrop-blur-[3px]" showCloseButton={false} forceRenderBackdrop>
        <div className="studio-window-header">
          <DialogTitle>{title}</DialogTitle>
          <DialogClose aria-label={locale === 'en' ? 'Close' : '关闭模型选择'} className="grid size-8 place-items-center rounded-full bg-muted text-muted-foreground hover:text-foreground">
            <X className="size-4" />
          </DialogClose>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function ComposerSettings({ children, inline = children }: { inline?: ReactNode; children: ReactNode }) {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [compact, setCompact] = useState(true);
  const slot = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (open || typeof ResizeObserver === 'undefined') return;
    const container = slot.current!;
    const controls = row.current!;
    const observer = new ResizeObserver(() => {
      if (container.clientWidth) setCompact(controls.offsetWidth > container.clientWidth);
    });
    observer.observe(container);
    observer.observe(controls);
    return () => observer.disconnect();
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <div ref={slot} className="studio-settings-slot" data-compact={compact}>
        {!open && <div ref={row} className="studio-inline-settings" inert={compact}>{inline}</div>}
        {compact && (
          <DialogTrigger className="studio-settings-trigger" aria-label={locale === 'en' ? 'Advanced settings' : '高级设置'}>
            <SlidersHorizontal className="size-3.5" />
            <span>{locale === 'en' ? 'More' : <>高级<span className="hidden min-[360px]:inline">设置</span></>}</span>
          </DialogTrigger>
        )}
      </div>
      <DialogContent className="studio-composer-window" overlayClassName="bg-black/45 backdrop-blur-[3px]" showCloseButton={false} forceRenderBackdrop>
        <div className="studio-window-header">
          <DialogTitle>{locale === 'en' ? 'Advanced settings' : '高级设置'}</DialogTitle>
          <DialogClose className="rounded-full bg-primary/10 px-3.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/15">{locale === 'en' ? 'Done' : '完成'}</DialogClose>
        </div>
        <div className="studio-settings-body">{open && children}</div>
      </DialogContent>
    </Dialog>
  );
}

export function ComposerAction({ title, children, ...props }: ComponentProps<typeof DialogClose> & { title: string }) {
  return (
    <DialogClose title={title} aria-label={title} {...props}>
      {children}<span className="studio-action-label">{title}</span>
    </DialogClose>
  );
}
