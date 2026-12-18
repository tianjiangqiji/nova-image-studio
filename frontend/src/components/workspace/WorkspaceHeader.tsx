'use client';

import { Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LanguageToggle } from '@/components/LanguageToggle';
import { WideModeToggle } from '@/components/WideModeToggle';
import { useI18n } from '@/lib/i18n';
import type { NovaQueueStatus } from '@/lib/ccode-task-client';

interface WorkspaceHeaderProps {
  queueStatus: NovaQueueStatus | null;
  wideMode: boolean;
  onToggleWideMode: () => void;
  onOpenSettings: () => void;
  onLogoClick?: () => void;
}

export function WorkspaceHeader({ queueStatus, wideMode, onToggleWideMode, onOpenSettings, onLogoClick }: WorkspaceHeaderProps) {
  const { t } = useI18n();
  const badge = 'shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-5 text-muted-foreground sm:px-3 sm:py-1 sm:text-xs sm:leading-normal';
  return (
    <header className={cn('flex items-start justify-between gap-2 sm:gap-4', wideMode && 'xl:hidden')}>
      <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onLogoClick}
          className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:rounded-xl"
          aria-label={t('header.logoAria')}
        >
          <img src="/favicon.png" alt="" className="h-8 w-8 flex-shrink-0 rounded-lg object-cover ring-1 ring-border/60 sm:h-11 sm:w-11 sm:rounded-xl" />
        </button>
        <div className="hidden min-w-0 space-y-1 sm:block">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{t('common.appName')}</h1>
          <p className="text-sm text-muted-foreground">{t('common.appSubtitle')}</p>
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 sm:flex-none sm:flex-col sm:items-end sm:gap-2">
        <div className="order-1 flex min-w-0 flex-1 flex-wrap items-center justify-start gap-1 sm:order-2 sm:flex-none sm:justify-end sm:gap-2">
          {queueStatus ? (
            <>
              <span className={badge}>{t('header.concurrency', { count: queueStatus.processingCount })}</span>
              {typeof queueStatus.queuedCount === 'number' && (
                <span className={cn(badge, typeof queueStatus.maxQueueSize === 'number' && queueStatus.queuedCount >= queueStatus.maxQueueSize && 'bg-destructive/10 text-destructive')}>
                  {t('header.queued', { count: queueStatus.queuedCount })}
                  {typeof queueStatus.maxQueueSize === 'number' && <span className="hidden sm:inline">{t('header.queuedMax', { max: queueStatus.maxQueueSize })}</span>}
                </span>
              )}
              <span className={badge}>{t('header.queueStatus', { status: queueStatus.acceptingNewTasks ? t('common.enabled') : t('common.disabled') })}</span>
              {queueStatus.serverMessage && (
                <span className={cn(badge, 'max-w-24 truncate bg-destructive/10 text-destructive sm:max-w-none')} title={queueStatus.serverMessage}>
                  {queueStatus.serverMessage}
                </span>
              )}
            </>
          ) : <span className="shrink-0 text-[10px] text-muted-foreground sm:text-xs">{t('header.queueUnknown')}</span>}
        </div>
        <div className="order-2 flex shrink-0 items-center justify-end gap-1.5 sm:order-1 sm:max-w-full sm:flex-wrap sm:gap-2">
          <LanguageToggle />
          <ThemeToggle />
          <WideModeToggle enabled={wideMode} onToggle={onToggleWideMode} />
          <Button variant="outline" size="sm" onClick={onOpenSettings} className="gap-0 px-2 sm:gap-2 sm:px-2.5" title={t('header.settings')} aria-label={t('header.settings')}>
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">{t('header.settings')}</span>
          </Button>
        </div>
      </div>
    </header>
  );
}
