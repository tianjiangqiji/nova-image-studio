'use client';

import { Bot, Film, Image as ImageIcon } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export type StudioMode = 'agent' | 'image' | 'video';

const MODES = [
  { value: 'agent' as const, icon: Bot, labelKey: 'studio.modeAgent' },
  { value: 'image' as const, icon: ImageIcon, labelKey: 'studio.modeImage' },
  { value: 'video' as const, icon: Film, labelKey: 'studio.modeVideo' },
];

export function StudioModeSwitch({ mode, onChange, className }: { mode: StudioMode; onChange: (mode: StudioMode) => void; className?: string }) {
  const { t } = useI18n();
  return (
    <div className={cn('studio-mode-switch', className)} role="tablist" aria-label={t('studio.modeSwitchAria')}>
      {MODES.map(item => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={mode === item.value}
          data-active={mode === item.value}
          onClick={() => onChange(item.value)}
        >
          <item.icon className="size-3.5" />
          <span>{t(item.labelKey)}</span>
        </button>
      ))}
    </div>
  );
}
