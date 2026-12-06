'use client';

import { useEffect, useState } from 'react';

// 1 = 常驻（直接显示） 2 = 私密（需密码） 3 = 关闭（完全隐藏）
export type PromptGalleryMode = '1' | '2' | '3';

export function usePromptGalleryConfig() {
  const [mode, setMode] = useState<PromptGalleryMode>('2'); // 默认私密
  const [passwordEnabled, setPasswordEnabled] = useState(false);
  const [providersLocked, setProvidersLocked] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch('/api/nova/config', { cache: 'no-store' })
      .then(res => res.json())
      .then((data: { promptGalleryMode?: string; promptGalleryPasswordEnabled?: boolean; providersLocked?: boolean }) => {
        if (cancelled) return;
        const raw = data.promptGalleryMode;
        setMode(raw === '1' || raw === '3' ? raw : '2');
        setPasswordEnabled(Boolean(data.promptGalleryPasswordEnabled));
        setProvidersLocked(Boolean(data.providersLocked));
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setMode('3');
          setReady(true);
        }
      });

    return () => { cancelled = true; };
  }, []);

  return { mode, passwordEnabled, providersLocked, ready };
}
