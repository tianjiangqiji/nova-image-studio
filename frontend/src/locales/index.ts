import zhCN from './zh-CN.json';
import en from './en.json';

export type Locale = 'zh-CN' | 'en';

export type LocaleMessages = typeof zhCN;

export const LOCALES: Record<Locale, LocaleMessages> = {
  'zh-CN': zhCN,
  en,
};
