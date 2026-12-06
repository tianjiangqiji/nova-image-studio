import { useCallback, useEffect, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/workspace/dialogs/ConfirmDialog';
import type { PromptGalleryMode } from '@/hooks/usePromptGalleryConfig';
import { t, useI18n } from '@/lib/i18n';

export function usePromptGalleryAccess(
  mode: PromptGalleryMode,
  passwordEnabled: boolean,
  onError: (message: string) => void,
  onUnlocked?: () => void,
) {
  const [access, setAccess] = useState({ mode, passwordEnabled, unlocked: false });
  if (access.mode !== mode || access.passwordEnabled !== passwordEnabled) {
    setAccess({ mode, passwordEnabled, unlocked: false });
  }
  const showPromptGallery = mode === '1' || (mode === '2' && access.unlocked);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const clickCountRef = useRef(0);
  const clickTimerRef = useRef<NodeJS.Timeout | null>(null);
  const navigateAfterUnlockRef = useRef(true);

  const handlePromptGalleryEntry = useCallback(() => {
    if (mode === '3') return;
    if (mode === '1' || (mode === '2' && !passwordEnabled)) {
      setAccess({ mode, passwordEnabled, unlocked: true });
      onUnlocked?.();
      return;
    }
    if (showPromptGallery) return;

    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    clickCountRef.current += 1;
    if (clickCountRef.current >= 7) {
      clickCountRef.current = 0;
      navigateAfterUnlockRef.current = true;
      setPasswordDialogOpen(true);
      return;
    }
    clickTimerRef.current = setTimeout(() => { clickCountRef.current = 0; }, 2000);
  }, [mode, onUnlocked, passwordEnabled, showPromptGallery]);

  const requestPromptGalleryAccess = useCallback(() => {
    if (mode === '3' || showPromptGallery) return;
    if (!passwordEnabled) {
      setAccess({ mode, passwordEnabled, unlocked: true });
      return;
    }
    navigateAfterUnlockRef.current = false;
    setPasswordDialogOpen(true);
  }, [mode, passwordEnabled, showPromptGallery]);

  const handlePasswordSubmit = useCallback(async () => {
    try {
      const response = await fetch('/api/nova/prompt-gallery/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await response.json().catch(() => ({ ok: false }));
      if (data.ok) {
        setAccess({ mode, passwordEnabled, unlocked: true });
        setPasswordDialogOpen(false);
        setPasswordInput('');
        if (navigateAfterUnlockRef.current) onUnlocked?.();
      } else {
        onError(t('promptGalleryAccess.errorWrong'));
        setPasswordInput('');
      }
    } catch {
      onError(t('promptGalleryAccess.errorVerifyFailed'));
    }
  }, [mode, onError, onUnlocked, passwordEnabled, passwordInput]);

  useEffect(() => {
    return () => {
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    };
  }, []);

  return {
    showPromptGallery,
    passwordDialogOpen,
    passwordInput,
    setPasswordDialogOpen,
    setPasswordInput,
    handlePromptGalleryEntry,
    requestPromptGalleryAccess,
    handlePasswordSubmit,
  };
}

export function PromptGalleryAccessDialog({
  open,
  passwordInput,
  onPasswordChange,
  onClose,
  onSubmit,
}: {
  open: boolean;
  passwordInput: string;
  onPasswordChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <ConfirmDialog
      title={t('promptGalleryAccess.title')}
      message={(
        <div className="space-y-3">
          <p>{t('promptGalleryAccess.description')}</p>
          <input
            type="password"
            value={passwordInput}
            placeholder={t('promptGalleryAccess.placeholder')}
            onChange={(event) => onPasswordChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onSubmit();
            }}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none"
            autoFocus
          />
        </div>
      )}
      confirmText={t('promptGalleryAccess.unlock')}
      variant="default"
      onConfirm={onSubmit}
      onCancel={onClose}
    />
  );
}
