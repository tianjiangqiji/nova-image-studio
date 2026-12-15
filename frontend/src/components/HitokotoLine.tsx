'use client';

import { useEffect, useState } from 'react';
import { hitokoto } from '@/lib/hitokoto';
import { useI18n } from '@/lib/i18n';

/** One-line quote under the header (ported from the Nova Space hero hint). */
export function HitokotoLine() {
  const { t } = useI18n();
  const [line, setLine] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void hitokoto().then(next => {
      if (!cancelled) setLine(next);
    });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  if (!line) return null;

  return (
    <button
      type="button"
      className="nova-hero-hint"
      title={t('novaNav.hitokotoTitle')}
      onClick={() => setRevision(v => v + 1)}
    >
      <span key={line} className="nova-tab-enter inline-block min-h-[18px]">{line}</span>
    </button>
  );
}
