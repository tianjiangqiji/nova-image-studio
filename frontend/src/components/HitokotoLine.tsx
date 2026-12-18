'use client';

import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { HITOKOTO_LINES } from '@/lib/hitokoto';

export function HitokotoLine() {
  const { locale } = useI18n();
  const [index, setIndex] = useState(0);
  const lines = HITOKOTO_LINES[locale];
  return (
    <button type="button" className="nova-hero-hint" title={locale === 'en' ? 'Show another line' : '换一句'} onClick={() => setIndex(prev => (prev + 1) % lines.length)}>
      <span key={index} className="nova-tab-enter inline-block min-h-[18px]">{lines[index]}</span>
    </button>
  );
}
