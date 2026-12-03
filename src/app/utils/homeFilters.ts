import { Translator } from '../i18n/LanguageProvider';

export const DEFAULT_LANGUAGE_OPTIONS = [
  'fr',
  'en',
  'ja',
  'ko',
  'es',
  'it',
  'de',
  'pt',
  'ru',
  'zh',
  'unknown',
];

export function toSortedUnique(items: string[]): string[] {
  return Array.from(new Set(items)).sort((a, b) => a.localeCompare(b, 'fr'));
}

export function normalizeLanguageCode(language: string | null | undefined): string {
  const normalized = String(language || '')
    .trim()
    .toLowerCase();

  if (!normalized) {
    return 'unknown';
  }

  const map: Record<string, string> = {
    fr: 'fr',
    francais: 'fr',
    français: 'fr',
    french: 'fr',
    en: 'en',
    anglais: 'en',
    english: 'en',
    ja: 'ja',
    japonais: 'ja',
    japanese: 'ja',
    ko: 'ko',
    coreen: 'ko',
    coréen: 'ko',
    korean: 'ko',
    es: 'es',
    espagnol: 'es',
    spanish: 'es',
    it: 'it',
    italien: 'it',
    italian: 'it',
    de: 'de',
    allemand: 'de',
    german: 'de',
    pt: 'pt',
    portugais: 'pt',
    portuguese: 'pt',
    ru: 'ru',
    russe: 'ru',
    russian: 'ru',
    zh: 'zh',
    chinois: 'zh',
    chinese: 'zh',
    inconnu: 'unknown',
    unknown: 'unknown',
  };

  return map[normalized] || normalized;
}

export function getLanguageLabel(language: string, t: Translator): string {
  const normalized = normalizeLanguageCode(language);

  const map: Record<string, string> = {
    fr: t('home.languages.french'),
    en: t('home.languages.english'),
    ja: t('home.languages.japanese'),
    ko: t('home.languages.korean'),
    es: t('home.languages.spanish'),
    it: t('home.languages.italian'),
    de: t('home.languages.german'),
    pt: t('home.languages.portuguese'),
    ru: t('home.languages.russian'),
    zh: t('home.languages.chinese'),
    unknown: t('home.languages.unknown'),
  };

  return map[normalized] || language;
}

export function yearToDateBounds(yearFrom: string, yearTo: string) {
  const parsedFrom = Number(yearFrom);
  const parsedTo = Number(yearTo);

  const safeFrom = Number.isFinite(parsedFrom) && parsedFrom > 0 ? parsedFrom : undefined;
  const safeTo = Number.isFinite(parsedTo) && parsedTo > 0 ? parsedTo : undefined;

  return { safeFrom, safeTo };
}

export function toTmdbOriginalLanguageCode(language: string): string | undefined {
  const normalized = normalizeLanguageCode(language);
  if (!normalized || normalized === 'all' || normalized === 'unknown') {
    return undefined;
  }
  return normalized;
}
