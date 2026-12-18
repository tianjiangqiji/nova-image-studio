'use client';

import { useState, useEffect } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button, buttonVariants } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Theme = 'light' | 'dark' | 'system';

const themeOptions: { value: Theme; labelKey: 'theme.light' | 'theme.dark' | 'theme.system'; icon: typeof Sun }[] = [
  { value: 'light', labelKey: 'theme.light', icon: Sun },
  { value: 'dark', labelKey: 'theme.dark', icon: Moon },
  { value: 'system', labelKey: 'theme.system', icon: Monitor },
];

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

function applyTheme(newTheme: Theme) {
  const root = document.documentElement;
  if (newTheme === 'system') {
    root.removeAttribute('data-theme');
  } else {
    root.setAttribute('data-theme', newTheme);
  }
}

export function ThemeToggle({ space = false }: { space?: boolean }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>('system');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      setMounted(true);
      try {
        const stored = localStorage.getItem('theme');
        if (!isTheme(stored)) return;
        setTheme(stored);
        applyTheme(stored);
      } catch {
        applyTheme('system');
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const selectTheme = (newTheme: string) => {
    if (!isTheme(newTheme)) return;
    setTheme(newTheme);
    try {
      localStorage.setItem('theme', newTheme);
    } catch {
      // Storage can be unavailable in hardened/private browser modes.
    }
    applyTheme(newTheme);
  };

  if (!mounted) {
    return (
      <Button variant="outline" size="icon" aria-label={t('theme.toggle')}>
        <div className="w-5 h-5" />
      </Button>
    );
  }

  const currentOption = themeOptions.find(o => o.value === theme)!;
  const CurrentIcon = currentOption.icon;
  const currentLabel = t(currentOption.labelKey);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={space ? 'nova-icon-btn' : cn(buttonVariants({ variant: "outline", size: "sm" }), "gap-0 px-2 sm:gap-2 sm:px-3")}
        title={t('theme.title', { label: currentLabel })}
        aria-label={t('theme.toggle')}
      >
        <CurrentIcon className="size-4" />
        <span className="hidden sm:inline">{currentLabel}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup value={theme} onValueChange={selectTheme}>
          {themeOptions.map((option) => {
            const Icon = option.icon;
            return (
              <DropdownMenuRadioItem key={option.value} value={option.value}>
                <Icon className="size-4" />
                {t(option.labelKey)}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
