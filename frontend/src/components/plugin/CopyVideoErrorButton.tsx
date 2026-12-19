'use client';

import { Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export function CopyVideoErrorButton({ error, showToast }: {
  error: string;
  showToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}) {
  const { locale } = useI18n();
  const manual = locale === 'en' ? 'Copy error details manually' : '请手动复制报错';
  const success = locale === 'en' ? 'Error copied' : '已复制报错';
  function copyError() {
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(error).then(
        () => showToast?.(success, 'success'),
        () => window.prompt(manual, error),
      );
      return;
    }

    const field = document.createElement('textarea');
    field.value = error;
    field.readOnly = true;
    field.className = 'fixed left-0 top-0 opacity-0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand?.('copy');
    field.remove();
    if (copied) return showToast?.(success, 'success');
    window.prompt(manual, error);
  }

  return (
    <Button type="button" variant="ghost" size="sm" onClick={copyError}
      className="rounded-lg border-current/20 bg-current/5 text-xs hover:bg-current/10 hover:text-inherit dark:hover:bg-current/10">
      <Copy />{locale === 'en' ? 'Copy error' : '复制报错'}
    </Button>
  );
}
