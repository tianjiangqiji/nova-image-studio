'use client';

import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { getUiMode, saveUiMode, type UiMode } from '@/lib/settings-storage';
import { useI18n } from '@/lib/i18n';
import { WorkspaceShell } from './WorkspaceShell';
import './studio.css';
import './space.css';

export default function WorkspaceApp() {
  const { t } = useI18n();
  const [mode, setMode] = useState(getUiMode);

  useEffect(() => {
    const light = window.matchMedia('(prefers-color-scheme: light)');
    const sync = () => document.documentElement.toggleAttribute('data-system-light', light.matches);
    sync();
    light.addEventListener('change', sync);
    return () => light.removeEventListener('change', sync);
  }, []);

  function chooseMode(next: UiMode) {
    saveUiMode(next);
    setMode(next);
  }

  return (
    <>
      <WorkspaceShell space={mode !== 'classic'} onUiModeChange={chooseMode} />
      <Dialog open={mode === null}>
        <DialogContent showCloseButton={false} overlayClassName="bg-slate-950/35 backdrop-blur-[5px]" className="space-welcome">
          <div aria-hidden="true" className="space-orbit">
            <span /><span /><span />
            <img src="/icon-192.png" alt="" width={66} height={66} />
          </div>
          <DialogTitle className="text-[clamp(19px,5vw,25px)] font-semibold tracking-tight">
            {t('space.welcome', { version: process.env.NEXT_PUBLIC_APP_VERSION! })}
          </DialogTitle>
          <DialogDescription className="mx-auto text-balance text-sm leading-6">
            {t('space.intro')}<br />{t('space.shared')}
          </DialogDescription>
          <button type="button" className="space-start" onClick={() => chooseMode('space')}>
            {t('space.start')} <ArrowRight size={17} />
          </button>
          <button type="button" className="mx-auto rounded-lg px-5 py-2 text-muted-foreground hover:text-foreground" onClick={() => chooseMode('classic')}>
            {t('space.back')}
          </button>
        </DialogContent>
      </Dialog>
    </>
  );
}
