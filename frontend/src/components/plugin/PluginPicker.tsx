'use client';

import { Package } from 'lucide-react';
import { Select } from '@/components/ui/select';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { InstalledPlugin } from '@/lib/plugin-schema';

export function PluginPicker({
  plugins,
  activeId,
  onSelect,
  className,
  compact,
}: {
  plugins: InstalledPlugin[];
  activeId: string;
  onSelect: (id: string) => void;
  /** 紧凑场景（如画布编排节点）可覆盖底部分隔线与间距 */
  className?: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  if (compact) {
    return (
      <Select
        ariaLabel={t('plugins.picker.label')}
        value={activeId}
        onValueChange={onSelect}
        className={cn('h-[30px] w-auto min-w-0 max-w-36 gap-1 rounded-full border-transparent bg-foreground/[.055] px-2.5 text-[11px] hover:bg-foreground/10 sm:max-w-48', className)}
        contentClassName="w-60 max-w-[calc(100vw-2rem)] rounded-xl"
        options={plugins.map(plugin => ({
          value: plugin.id,
          label: <span className="flex min-w-0 items-center gap-1.5"><Package className="size-3 shrink-0" /><span className="truncate">{plugin.name}</span></span>,
        }))}
      />
    );
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5 border-b border-border/50 pb-3', className)}>
      <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
        <Package className="size-3" />
        {t('plugins.picker.label')}
      </span>
      {plugins.map(plugin => (
        <button
          key={plugin.id}
          type="button"
          aria-pressed={plugin.id === activeId}
          onClick={() => onSelect(plugin.id)}
          title={`${plugin.name} v${plugin.version}${plugin.description ? ` · ${plugin.description}` : ''}`}
          className={cn(
            'rounded-xl border px-2.5 py-1 text-[11px] transition-all duration-150 active:scale-95',
            plugin.id === activeId
              ? 'border-primary/60 bg-primary/10 font-medium text-foreground'
              : 'border-border bg-card text-muted-foreground hover:text-foreground',
          )}
        >
          {plugin.name}
        </button>
      ))}
    </div>
  );
}
