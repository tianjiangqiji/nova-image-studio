'use client';

import { useSyncExternalStore } from 'react';
import { LOCALES, type Locale, type LocaleMessages } from '@/locales';

export type { Locale, LocaleMessages };

export const LOCALE_STORAGE_KEY = 'nova-locale';

type Primitive = string | number | boolean;
export type TranslationParams = Record<string, Primitive>;

type DotKeys<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends Record<string, unknown>
    ? DotKeys<T[K], `${Prefix}${K}.`>
    : `${Prefix}${K}`;
}[keyof T & string];

export type TranslationKey = DotKeys<LocaleMessages>;

export function isSupportedLocale(value: unknown): value is Locale {
  return value === 'zh-CN' || value === 'en';
}

/**
 * Detect default UI locale from browser/OS language settings.
 * Chinese (`zh`, `zh-CN`, `zh-TW`, `zh-HK`, etc.) -> `zh-CN`; everything else -> `en`.
 */
export function detectSystemLocale(): Locale {
  if (typeof navigator === 'undefined') return 'zh-CN';
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length > 0
    ? navigator.languages
    : [navigator.language];
  for (const raw of candidates) {
    if (typeof raw !== 'string' || !raw.trim()) continue;
    return raw.trim().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  }
  return 'zh-CN';
}

export function readStoredLocale(): Locale | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isSupportedLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function resolvePreferredLocale(): Locale {
  return readStoredLocale() ?? detectSystemLocale();
}

const listeners = new Set<() => void>();

// During real browser SSR/static-export hydration, `#app-boot-loader` is present in HTML;
// start at `zh-CN` until `syncLocaleFromBrowser()` runs on mount so initial hydration matches
// static HTML without React #418 mismatches. In jsdom tests (no boot loader), resolve immediately.
let bootHydrated = typeof document === 'undefined' || !document.getElementById('app-boot-loader');
let activeLocale: Locale = typeof window === 'undefined'
  ? 'zh-CN'
  : (bootHydrated ? resolvePreferredLocale() : 'zh-CN');

function applyDocumentLocale(locale: Locale): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = locale;
  const title = LOCALES[locale].meta.title;
  if (title && document.title !== title) {
    document.title = title;
  }
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getLocale(): Locale {
  if (typeof window !== 'undefined' && !bootHydrated && typeof document !== 'undefined' && !document.getElementById('app-boot-loader')) {
    bootHydrated = true;
    activeLocale = resolvePreferredLocale();
  }
  return activeLocale;
}

export function getServerLocale(): Locale {
  return 'zh-CN';
}

/** Sync client locale from localStorage / navigator.language right after mount. */
export function syncLocaleFromBrowser(): Locale {
  bootHydrated = true;
  const next = resolvePreferredLocale();
  const changed = next !== activeLocale;
  activeLocale = next;
  applyDocumentLocale(next);
  if (changed) notify();
  return next;
}

export function setLocale(locale: Locale): void {
  bootHydrated = true;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage write failures in private/restricted browser modes.
    }
  }
  const changed = activeLocale !== locale;
  activeLocale = locale;
  applyDocumentLocale(locale);
  if (changed) notify();
}

export function toggleLocale(): Locale {
  const next: Locale = getLocale() === 'zh-CN' ? 'en' : 'zh-CN';
  setLocale(next);
  return next;
}

export function resetLocaleForTests(): void {
  bootHydrated = true;
  activeLocale = typeof window === 'undefined' ? 'zh-CN' : resolvePreferredLocale();
  applyDocumentLocale(activeLocale);
  notify();
}

function lookupMessage(messages: LocaleMessages, key: string): string | undefined {
  let cursor: unknown = messages;
  for (const part of key.split('.')) {
    if (!cursor || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === 'string' ? cursor : undefined;
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (
    name in params ? String(params[name]) : `{${name}}`
  ));
}

export function translate(locale: Locale, key: TranslationKey | (string & {}), params?: TranslationParams): string {
  const raw = lookupMessage(LOCALES[locale], key)
    ?? lookupMessage(LOCALES['zh-CN'], key)
    ?? key;
  return interpolate(raw, params);
}

export function t(key: TranslationKey | (string & {}), params?: TranslationParams): string {
  return translate(getLocale(), key, params);
}

export function getIntlLocale(locale: Locale = getLocale()): string {
  return locale === 'zh-CN' ? 'zh-CN' : 'en-US';
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, getServerLocale);
}

const BOUND_T: Record<Locale, (key: TranslationKey | (string & {}), params?: TranslationParams) => string> = {
  'zh-CN': (key, params) => translate('zh-CN', key, params),
  en: (key, params) => translate('en', key, params),
};

export function useI18n() {
  const locale = useLocale();
  return {
    locale,
    setLocale,
    toggleLocale,
    t: BOUND_T[locale],
  };
}
