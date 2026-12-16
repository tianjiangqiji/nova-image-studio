'use client';

import { AlertTriangle, PackageOpen, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { PluginRegistrySnapshot } from '@/lib/plugin-registry-client';

/**
 * 一个视频插件都没装（或全部加载失败）时的说明。
 *
 * 开源版不内置任何上游协议，所以这是全新部署的默认状态——文案要直接告诉管理员
 * 该往哪个目录放什么，而不是一句「暂无数据」。
 */
export function PluginEmptyState({
  registry,
  onRetry,
}: {
  registry: PluginRegistrySnapshot;
  onRetry?: () => void;
}) {
  const { t } = useI18n();
  const hasFailures = registry.failures.length > 0;

  return (
    <div className="rounded-2xl border border-dashed border-border bg-card/60 p-6 sm:p-8">
      <div className="mx-auto max-w-lg space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
          <PackageOpen className="size-6" />
        </div>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-foreground">{t('plugins.empty.noPluginTitle')}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t('plugins.empty.noPluginDescPrefix')}
            <code className="font-mono">{registry.pluginsDir || 'backend/plugins/'}</code>
            {t('plugins.empty.noPluginDescSuffix')}
          </p>
        </div>

        <div className="space-y-2 rounded-xl border border-border/60 bg-muted/30 p-3 text-left">
          <code className="block break-all rounded-lg bg-background px-2 py-1.5 font-mono text-[11px] text-muted-foreground">
            {registry.pluginsDir || 'backend/plugins/<plugin-id>/'}
          </code>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            <code className="font-mono">manifest.json</code> · <code className="font-mono">index.js</code> / <code className="font-mono">provider.json</code> · <code className="font-mono">ui.schema.json</code> · <code className="font-mono">docs/plugins/</code>
          </p>
        </div>

            {hasFailures && (
          <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-left">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-destructive">
              <AlertTriangle className="size-3.5" />
              {t('plugins.empty.loadFailedTitle', { count: registry.failures.length })}
            </p>
            {registry.failures.map(failure => (
              <div key={failure.id} className="space-y-0.5">
                <p className="font-mono text-[11px] text-foreground">{failure.id}</p>
                <p className="text-[11px] leading-relaxed text-destructive/90">{failure.error}</p>
              </div>
            ))}
            <p className="text-[11px] text-muted-foreground">{t('plugins.empty.loadFailedHint')}</p>
          </div>
        )}

        {onRetry && (
          <div className="pt-1">
            <Button type="button" variant="outline" size="sm" onClick={onRetry} className="gap-1.5 rounded-full">
              <RefreshCw className="size-3.5" />
              重新检测插件
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
