'use client';

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { useI18n } from '@/lib/i18n';

interface WideModeToggleProps {
  enabled: boolean;
  onToggle: () => void;
}

export function WideModeToggle({ enabled, onToggle }: WideModeToggleProps) {
  const { t } = useI18n();
  const Icon = enabled ? PanelLeftClose : PanelLeftOpen;
  const label = enabled ? t('wideMode.exit') : t('wideMode.enter');

  return (
    <span className="hidden xl:inline-flex">
      <button
        type="button"
        onClick={onToggle}
        className="nova-icon-btn"
        aria-pressed={enabled}
        title={label}
        aria-label={label}
      >
        <Icon className="size-4" />
      </button>
    </span>
  );
}
