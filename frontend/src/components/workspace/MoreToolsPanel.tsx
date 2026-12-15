'use client';

import { ArrowUpRight, Film, ScanSearch, Scissors, Sparkles } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

export type ToolTabValue = 'image-generation' | 'video-generation' | 'image-to-slice' | 'reverse-prompt' | 'gif';

const TOOLS: Array<{ tab: ToolTabValue; icon: typeof Sparkles; titleKey: string; descKey: string }> = [
  { tab: 'image-to-slice', icon: Scissors, titleKey: 'novaNav.toolSlice', descKey: 'novaNav.toolSliceDesc' },
  { tab: 'reverse-prompt', icon: ScanSearch, titleKey: 'novaNav.toolReversePrompt', descKey: 'novaNav.toolReversePromptDesc' },
  { tab: 'gif', icon: Film, titleKey: 'novaNav.toolGif', descKey: 'novaNav.toolGifDesc' },
];

interface MoreToolsPanelProps {
  onOpenTool: (tab: ToolTabValue) => void;
}

/** “更多工具”入口页：把原有工具面板收拢成卡片列表，点击后进入对应面板。 */
export function MoreToolsPanel({ onOpenTool }: MoreToolsPanelProps) {
  const { t } = useI18n();

  return (
    <div className="nova-reveal-in mx-auto w-full max-w-5xl px-1 py-4">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t('novaNav.toolsTitle')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('novaNav.toolsSubtitle')}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TOOLS.map(({ tab, icon: Icon, titleKey, descKey }) => (
          <button
            key={tab}
            type="button"
            onClick={() => onOpenTool(tab)}
            className="nova-card-hover group flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-center justify-between">
              <span className="grid size-10 place-items-center rounded-xl border border-border bg-muted text-primary">
                <Icon className="size-5" />
              </span>
              <ArrowUpRight className="size-4 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
            </span>
            <span className="text-[15px] font-semibold text-foreground">{t(titleKey)}</span>
            <span className="text-[13px] leading-relaxed text-muted-foreground">{t(descKey)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
