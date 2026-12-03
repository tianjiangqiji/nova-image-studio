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
  const [showPromptGallery, setShowPromptGallery] = useState(mode === '1');
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [, setClickCount] = useState(0);
  const clickTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (mode === '2') return;

    setShowPromptGallery(mode === '1');
  }, [mode]);

  const handlePromptGalleryEntry = useCallback(() => {
    if (mode === '3') return;
    if (mode === '1' || (mode === '2' && !passwordEnabled)) {
      setShowPromptGallery(true);
      onUnlocked?.();
      return;
    }
    if (showPromptGallery) return;

    setClickCount((prev) => {
      const next = prev + 1;
      if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
      if (next >= 7) {
        setPasswordDialogOpen(true);
        return 0;
      }
      clickTimerRef.current = setTimeout(() => {
        setClickCount(0);
      }, 2000);
      return next;
    });
  }, [mode, onUnlocked, passwordEnabled, showPromptGallery]);

  const handlePasswordSubmit = useCallback(async () => {
    try {
      const response = await fetch('/api/nova/prompt-gallery/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = await response.json().catch(() => ({ ok: false }));
      if (data.ok) {
        setShowPromptGallery(true);
        setPasswordDialogOpen(false);
        setPasswordInput('');
        onUnlocked?.();
      } else {
        onError(t('promptGalleryAccess.errorWrong'));
        setPasswordInput('');
      }
    } catch {
      onError(t('promptGalleryAccess.errorVerifyFailed'));
    }
  }, [onError, onUnlocked, passwordInput]);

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
