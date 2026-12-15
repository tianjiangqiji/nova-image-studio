'use client';

import { useEffect, useRef, useState } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n';

type Theme = 'light' | 'dark' | 'system';

const themeOptions: { value: Theme; labelKey: 'theme.light' | 'theme.dark' | 'theme.system'; icon: typeof Sun }[] = [
  { value: 'light', labelKey: 'theme.light', icon: Sun },
  { value: 'dark', labelKey: 'theme.dark', icon: Moon },
  { value: 'system', labelKey: 'theme.system', icon: Monitor },
];

function isTheme(value: string | null): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system';
}

/** Nova Space 默认深色；system 会解析成明确的 light / dark 写进 data-theme。 */
function resolveTheme(theme: Theme): 'light' | 'dark' {
  if (theme !== 'system') return theme;
  if (typeof window === 'undefined') return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  document.documentElement.setAttribute('data-theme', resolveTheme(theme));
}

export function ThemeToggle() {
  const { t } = useI18n();
  const [theme, setTheme] = useState<Theme>('dark');
  const themeRef = useRef<Theme>('dark');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;
      let stored: Theme = 'dark';
      try {
        const raw = localStorage.getItem('theme');
        if (isTheme(raw)) stored = raw;
      } catch {
        // Storage can be unavailable in hardened/private browser modes.
      }
      themeRef.current = stored;
      setTheme(stored);
      applyTheme(stored);
      setMounted(true);
    });

    const mql = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      if (themeRef.current === 'system') applyTheme('system');
    };
    mql.addEventListener('change', onChange);

    return () => {
      cancelled = true;
      mql.removeEventListener('change', onChange);
    };
  }, []);

  const selectTheme = (newTheme: string) => {
    if (!isTheme(newTheme)) return;
    themeRef.current = newTheme;
    setTheme(newTheme);
    try {
      localStorage.setItem('theme', newTheme);
    } catch {
      // Storage can be unavailable in hardened/private browser modes.
    }
    applyTheme(newTheme);
  };

  if (!mounted) {
    return <span className="nova-icon-btn" aria-hidden="true" />;
  }

  const currentOption = themeOptions.find(o => o.value === theme) ?? themeOptions[2];
  const CurrentIcon = currentOption.icon;
  const currentLabel = t(currentOption.labelKey);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="nova-icon-btn"
        title={t('theme.title', { label: currentLabel })}
        aria-label={t('theme.toggle')}
      >
        <CurrentIcon className="size-4" />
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
