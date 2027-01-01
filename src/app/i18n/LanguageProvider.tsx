import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';
import en from './locales/en';
import fr from './locales/fr';

export type SupportedLanguage = 'fr' | 'en';

type DeepString<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepString<T[K]>;
};

export type I18nMessages = DeepString<typeof fr>;

type Join<K, P> = K extends string | number
  ? P extends string | number
    ? `${K}.${P}`
    : never
  : never;

type Leaves<T, Prev extends string = ''> = {
  [K in keyof T]: T[K] extends string
    ? Prev extends ''
      ? K & string
      : Join<Prev, K & string>
    : T[K] extends Record<string, unknown>
      ? Leaves<T[K], Prev extends '' ? K & string : Join<Prev, K & string>>
      : never;
}[keyof T];

type I18nKey = Leaves<I18nMessages>;

interface Dictionary {
  [key: string]: string | Dictionary;
}

export type Translator = (key: I18nKey, vars?: Record<string, string | number>) => string;

type I18nContextValue = {
  language: SupportedLanguage;
  setLanguage: (nextLanguage: SupportedLanguage) => void;
  t: Translator;
  availableLanguages: Array<{ code: SupportedLanguage; label: string }>;
};

const dictionaries: Record<SupportedLanguage, Dictionary> = {
  fr: fr as unknown as Dictionary,
  en: en as unknown as Dictionary,
};

const I18nContext = createContext<I18nContextValue | undefined>(undefined);

function resolveKey(dictionary: Dictionary, key: string): string {
  const value = key.split('.').reduce<string | Dictionary | undefined>((acc, segment) => {
    if (!acc || typeof acc === 'string') {
      return undefined;
    }

    return acc[segment];
  }, dictionary);

  return typeof value === 'string' ? value : key;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) {
    return template;
  }

  return template.replace(/\{\{([^}]+)\}\}/g, (_match, token) => {
    const key = String(token || '').trim();
    return key in vars ? String(vars[key]) : '';
  });
}

function parseSupportedLanguage(input: unknown): SupportedLanguage {
  if (input === 'en') {
    return 'en';
  }

  return 'fr';
}

export function LanguageProvider({ children }: Readonly<{ children: ReactNode }>) {
  const { user } = useAuth();
  const [language, setLanguage] = useState<SupportedLanguage>('en');

  useEffect(() => {
    const settingsLanguage = parseSupportedLanguage(
      user?.settings?.language as string | undefined,
    );
    setLanguage(settingsLanguage);
  }, [user]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<I18nContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key, vars) => {
        const dictionary = dictionaries[language] || dictionaries.fr;
        return interpolate(resolveKey(dictionary, key), vars);
      },
      availableLanguages: [
        { code: 'fr', label: 'Français' },
        { code: 'en', label: 'English' },
      ],
    }),
    [language],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within LanguageProvider');
  }

  return context;
}
