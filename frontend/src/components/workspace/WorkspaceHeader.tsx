'use client';

import { Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { ThemeToggle } from '@/components/ThemeToggle';
import { LanguageToggle } from '@/components/LanguageToggle';
import { useI18n } from '@/lib/i18n';
import type { NovaQueueStatus } from '@/lib/ccode-task-client';

interface WorkspaceHeaderProps {
  queueStatus: NovaQueueStatus | null;
  onOpenSettings: () => void;
  onLogoClick?: () => void;
  /** 左侧模式切换（Agent 模式 / 画布模式），只在创作中心的 Agent / 画布页显示。 */
  modeSegment?: ReactNode;
}

export function WorkspaceHeader({ queueStatus, onOpenSettings, onLogoClick, modeSegment }: WorkspaceHeaderProps) {
  const { t } = useI18n();

  return (
    <header className="nova-shell-header sticky top-0 z-30 flex min-h-[60px] shrink-0 flex-wrap items-center justify-between gap-2 px-[21px] pb-2 pt-3">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
          aria-label={t('header.logoAria')}
        >
          <img src="/favicon.png" alt="" className="size-8 shrink-0 rounded-lg object-cover ring-1 ring-border/60" />
          <span className="nova-brand hidden truncate text-[15px] sm:inline">{t('common.appName')}</span>
        </button>
        {modeSegment}
      </div>

      <div className="flex min-w-0 flex-wrap items-center justify-end gap-1.5">
        {queueStatus ? (
          <>
            <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] leading-none text-muted-foreground">
              {t('header.concurrency', { count: queueStatus.processingCount })}
            </span>
            {typeof queueStatus.queuedCount === 'number' && typeof queueStatus.maxQueueSize === 'number' && (
              <span className={cn(
                'shrink-0 rounded-full px-2.5 py-1 text-[11px] leading-none',
                queueStatus.queuedCount >= queueStatus.maxQueueSize
                  ? 'bg-destructive/10 text-destructive'
                  : 'bg-muted text-muted-foreground'
              )}>
                {t('header.queued', { count: queueStatus.queuedCount })}{t('header.queuedMax', { max: queueStatus.maxQueueSize })}
              </span>
            )}
            {typeof queueStatus.queuedCount === 'number' && typeof queueStatus.maxQueueSize !== 'number' && (
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] leading-none text-muted-foreground">
                {t('header.queued', { count: queueStatus.queuedCount })}
              </span>
            )}
            <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[11px] leading-none text-muted-foreground">
              {t('header.queueStatus', { status: queueStatus.acceptingNewTasks ? t('common.enabled') : t('common.disabled') })}
            </span>
            {queueStatus.serverMessage && (
              <span className="max-w-40 shrink-0 truncate rounded-full bg-destructive/10 px-2.5 py-1 text-[11px] leading-none text-destructive">
                {queueStatus.serverMessage}
              </span>
            )}
          </>
        ) : (
          <span className="shrink-0 text-[11px] text-muted-foreground">{t('header.queueUnknown')}</span>
        )}

        <LanguageToggle />
        <ThemeToggle />
        <button
          type="button"
          className="nova-icon-btn"
          onClick={onOpenSettings}
          title={t('header.settings')}
          aria-label={t('header.settings')}
        >
          <Settings className="size-4" />
        </button>
      </div>
    </header>
  );
}
