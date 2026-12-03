'use client';

import { Languages } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={toggleLocale}
      title={title}
      aria-label={title}
      className={cn(
        showFullLabel
          ? 'w-full justify-start gap-2 rounded-xl px-3 text-xs'
          : 'gap-1 px-2 sm:gap-1.5 sm:px-2.5',
        className,
      )}
    >
      <Languages className="size-4 shrink-0" />
      <span className={showFullLabel ? undefined : 'text-xs font-medium'}>
        {showFullLabel ? fullLabel : shortLabel}
      </span>
    </Button>
  );
}
