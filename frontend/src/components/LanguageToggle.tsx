'use client';

import { Languages } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

interface LanguageToggleProps {
  className?: string;
  showFullLabel?: boolean;
}

export function LanguageToggle({ className, showFullLabel = false }: LanguageToggleProps) {
  const { locale, toggleLocale, t } = useI18n();
  const isZh = locale === 'zh-CN';
  const title = isZh ? t('language.switchToEn') : t('language.switchToZh');
  const shortLabel = isZh ? t('language.zhShort') : t('language.enShort');
  const fullLabel = isZh ? t('language.zhName') : t('language.enName');

  return (
    <button
      type="button"
      onClick={toggleLocale}
      title={title}
      aria-label={title}
      className={cn('nova-pill', className)}
    >
      <Languages className="size-4 shrink-0" />
      <span className="text-xs font-medium">
        {showFullLabel ? fullLabel : shortLabel}
      </span>
    </button>
  );
}
