import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LanguageToggle } from '@/components/LanguageToggle';
import {
  LOCALE_STORAGE_KEY,
  detectSystemLocale,
  getLocale,
  resetLocaleForTests,
  resolvePreferredLocale,
  setLocale,
  syncLocaleFromBrowser,
  t,
  toggleLocale,
} from '@/lib/i18n';
import { localizePlugin, type InstalledPlugin, type PluginUiSchema } from '@/lib/plugin-schema';
import { LOCALES } from '@/locales';

function setBrowserLanguages(languages: string[], primary = languages[0] ?? ''): void {
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });
  Object.defineProperty(navigator, 'language', { value: primary, configurable: true });
}

function collectLeafEntries(obj: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof obj === 'string') {
    out.set(prefix, obj);
    return out;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error(`Unexpected non-object/non-string locale entry at "${prefix}"`);
  }
  for (const [key, val] of Object.entries(obj)) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    for (const [leafKey, leafVal] of collectLeafEntries(val, nextKey)) {
      out.set(leafKey, leafVal);
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

function loadDiskPlugin(id: string): InstalledPlugin {
  const dir = path.resolve(process.cwd(), '..', 'backend', 'plugins', id);
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  let uiSchema: PluginUiSchema | null = null;
  try {
    uiSchema = JSON.parse(readFileSync(path.join(dir, 'ui.schema.json'), 'utf8')) as PluginUiSchema;
  } catch {
    uiSchema = null;
  }
  let locales: InstalledPlugin['locales'] | undefined;
  try {
    locales = { en: JSON.parse(readFileSync(path.join(dir, 'locales', 'en.json'), 'utf8')) };
  } catch {
    locales = undefined;
  }
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    kind: manifest.kind ?? 'video',
    capabilities: manifest.capabilities,
    description: manifest.description ?? '',
    author: manifest.author ?? '',
    homepage: manifest.homepage ?? '',
    outputs: manifest.outputs ?? [],
    credential: manifest.credential,
    permissions: manifest.permissions,
    sponsor: manifest.sponsor ?? null,
    provider: manifest.provider ?? null,
    media: manifest.media ?? {},
    models: (manifest.models ?? []).map((model: Record<string, unknown>) => ({
      id: model.id,
      name: model.name,
      shortName: model.shortName ?? model.name,
      description: model.description ?? '',
      price: model.price ?? null,
    })),
    uiSchema,
    ...(locales ? { locales } : {}),
  } as InstalledPlugin;
}

describe('host i18n system', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setBrowserLanguages(['zh-CN', 'zh'], 'zh-CN');
    resetLocaleForTests();
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    setBrowserLanguages(['zh-CN', 'zh'], 'zh-CN');
    resetLocaleForTests();
  });

  it('detects Chinese locales as zh-CN and non-Chinese locales as en on startup', () => {
    for (const lang of ['zh', 'zh-CN', 'zh-TW', 'zh-HK', 'zh-Hans-SG']) {
      setBrowserLanguages([lang], lang);
      expect(detectSystemLocale()).toBe('zh-CN');
      expect(resolvePreferredLocale()).toBe('zh-CN');
    }

    for (const lang of ['en', 'en-US', 'en-GB', 'ja-JP', 'fr-FR', 'de']) {
      setBrowserLanguages([lang], lang);
      expect(detectSystemLocale()).toBe('en');
      expect(resolvePreferredLocale()).toBe('en');
    }

    setBrowserLanguages([], 'es-ES');
    expect(detectSystemLocale()).toBe('en');
  });

  it('prefers stored locale over system language and falls back cleanly on invalid storage', () => {
    setBrowserLanguages(['en-US'], 'en-US');
    expect(syncLocaleFromBrowser()).toBe('en');

    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'zh-CN');
    expect(resolvePreferredLocale()).toBe('zh-CN');
    expect(syncLocaleFromBrowser()).toBe('zh-CN');

    window.localStorage.setItem(LOCALE_STORAGE_KEY, 'invalid-locale');
    expect(resolvePreferredLocale()).toBe('en');
  });

  it('persists manual switch via setLocale and 2-way toggleLocale and syncs document metadata', () => {
    setLocale('en');
    expect(getLocale()).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(LOCALES.en.meta.title);

    const toggledBack = toggleLocale();
    expect(toggledBack).toBe('zh-CN');
    expect(getLocale()).toBe('zh-CN');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('zh-CN');
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.title).toBe(LOCALES['zh-CN'].meta.title);
    expect(t('tabs.imageGeneration')).toBe(LOCALES['zh-CN'].tabs.imageGeneration);
  });

  it('maintains 100% key parity and placeholder parity between zh-CN and en dictionaries', () => {
    const zhLeaves = collectLeafEntries(LOCALES['zh-CN']);
    const enLeaves = collectLeafEntries(LOCALES.en);
    const allowEmptyEn = new Set(['plugins.mediaField.countUnit']);

    expect([...zhLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());

    for (const [key, zhValue] of zhLeaves) {
      const enValue = enLeaves.get(key);
      expect(zhValue.trim().length, `empty zh-CN key: ${key}`).toBeGreaterThan(0);
      if (!allowEmptyEn.has(key)) {
        expect(enValue?.trim().length, `empty en key: ${key}`).toBeGreaterThan(0);
      }
      expect(
        extractPlaceholders(enValue || ''),
        `placeholder mismatch at key "${key}"`,
      ).toEqual(extractPlaceholders(zhValue));
    }
  });

  it('renders outside-Settings LanguageToggle and flips locale directly on click', () => {
    render(<LanguageToggle showFullLabel />);
    const button = screen.getByRole('button', { name: LOCALES['zh-CN'].language.switchToEn });
    expect(button).toHaveTextContent(LOCALES['zh-CN'].language.zhName);

    fireEvent.click(button);
    expect(getLocale()).toBe('en');
    expect(window.localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(screen.getByRole('button', { name: LOCALES.en.language.switchToZh })).toHaveTextContent(
      LOCALES.en.language.enName,
    );
  });
});

describe('plugin i18n localization', () => {
  it('localizes plugin fields, sponsor banner, models, and uiSchema to en and keeps zh-CN base', () => {
    const yaoxing = loadDiskPlugin('yaoxing');
    const localizedPlugin: InstalledPlugin = {
      ...yaoxing,
      locales: {
        en: {
          description: 'Official self-hosted high-value API relay',
          credential: { label: 'Video API Key' },
          sponsor: {
            badge: 'Official',
            links: ['Console', 'API Token'],
          },
          models: {
            'seedance-2.5': { description: '480P-720P · 2-30s · 30 images / 10 videos / 10 audio' },
          },
          uiSchema: {
            modelSelector: {
              facets: { tier: { label: 'Tier' } },
            },
            fields: {
              seconds: { suffix: 's' },
              prompt: { presets: ['Cinematic movement, 4K ultra HD quality'] },
            },
          },
        },
      },
    };
    expect(localizePlugin(localizedPlugin, 'zh-CN')).toBe(localizedPlugin);

    const enPlugin = localizePlugin(localizedPlugin, 'en');
    expect(enPlugin.description).toBe('Official self-hosted high-value API relay');
    expect(enPlugin.credential.label).toBe('Video API Key');
    expect(enPlugin.sponsor?.badge).toBe('Official');
    expect(enPlugin.sponsor?.links?.map((l) => l.label)).toEqual(['Console', 'API Token']);
    expect(enPlugin.models.find(model => model.id === 'seedance-2.5')?.description).toContain('30 images / 10 videos / 10 audio');
    expect(enPlugin.uiSchema?.modelSelector.facets[0]?.label).toBe('Tier');
    expect(enPlugin.uiSchema?.fields.find((f) => f.key === 'seconds')?.suffix).toBe('s');
    expect(enPlugin.uiSchema?.fields.find((f) => f.key === 'prompt')?.presets?.[0]).toContain('4K ultra HD');
  });

  it('localizes provider plugin metadata and presetModels names in en', () => {
    const providerPlugin: InstalledPlugin = {
      id: 'sample-provider',
      name: 'SampleProvider',
      version: '1.0.0',
      kind: 'provider',
      capabilities: ['text', 'image'],
      description: '统一网关',
      author: 'Sample',
      homepage: 'https://sample.test',
      outputs: ['text', 'image'],
      credential: { source: 'client', label: 'API Key', defaultBaseUrl: 'https://api.sample.test/v1' },
      permissions: { hosts: ['api.sample.test'] },
      sponsor: {
        badge: '赞助',
        links: [
          { label: '注册', url: 'https://sample.test/signup' },
          { label: '模型列表', url: 'https://sample.test/models' },
        ],
      },
      provider: {
        defaultKind: 'openai-compatible',
        listProtocol: 'openai',
        presetModels: [{ modelId: 'sample/free', name: '免费路由', uses: ['text'] }],
      },
      media: {},
      models: [],
      uiSchema: null,
      locales: {
        en: {
          sponsor: { badge: 'Sponsor', links: ['Sign Up / Get Key', 'Model Catalog'] },
          provider: { presetModels: { 'sample/free': { name: 'Sample Free (Free Route)' } } },
        },
      },
    };
    const enProvider = localizePlugin(providerPlugin, 'en');

    expect(enProvider.sponsor?.badge).toBe('Sponsor');
    expect(enProvider.sponsor?.links?.map((l) => l.label)).toEqual(['Sign Up / Get Key', 'Model Catalog']);
    expect(enProvider.provider?.presetModels?.find((m) => m.modelId === 'sample/free')?.name).toBe(
      'Sample Free (Free Route)',
    );
  });

  it('falls back to synthesized English defaults and base fields when locale bundle is absent', () => {
    const yaoxingWithoutLocale: InstalledPlugin = {
      ...loadDiskPlugin('yaoxing'),
      locales: undefined,
    };
    const fallbackYaoxing = localizePlugin(yaoxingWithoutLocale, 'en');
    expect(fallbackYaoxing.description).toBe(yaoxingWithoutLocale.description);

    const synthPlugin: InstalledPlugin = {
      ...yaoxingWithoutLocale,
      locales: undefined,
      uiSchema: {
        apiVersion: 1,
        modelSelector: {
          label: '模型选择',
          facets: [{ key: 'tier', label: '模型' }],
          facetOptions: { tier: [{ value: 'std', label: 'Std' }] },
          variants: [{ model: 'seedance-2.5', tier: 'std' }],
        },
        fields: [
          {
            key: 'seconds',
            type: 'select-grid',
            label: '视频时长',
            suffix: '秒',
            options: [{ value: 5, label: '5 秒' }],
          },
        ],
      },
    };
    const localized = localizePlugin(synthPlugin, 'en');
    expect(localized.uiSchema?.modelSelector.label).toBe('Model Selection');
    expect(localized.uiSchema?.modelSelector.facets[0]?.label).toBe('Model');
    expect(localized.uiSchema?.fields[0]?.label).toBe('Duration');
    expect(localized.uiSchema?.fields[0]?.suffix).toBe('s');
    expect(localized.uiSchema?.fields[0]?.options?.[0]?.label).toBe('5s');
  });
});
