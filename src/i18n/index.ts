/**
 * i18n scaffold — Phase 6.1
 *
 * Simple translation table with a t() helper and a live locale state.
 * Locale is persisted in localStorage under "unsettled:locale".
 * English is the only shipping locale; other locale keys are validated
 * against the English baseline at test time.
 */

import enStrings from "./en.json";

export type Locale = "en";
export const SUPPORTED_LOCALES: readonly Locale[] = ["en"];
export const DEFAULT_LOCALE: Locale = "en";

const LOCALE_STORAGE_KEY = "unsettled:locale";

// Translation tables keyed by locale
const TRANSLATIONS: Record<Locale, Record<string, string>> = {
  en: enStrings as Record<string, string>,
};

let _currentLocale: Locale = DEFAULT_LOCALE;

/** Read the persisted locale from localStorage (safe in SSR/test). */
export function readStoredLocale(): Locale {
  try {
    const stored = typeof localStorage !== "undefined" ? localStorage.getItem(LOCALE_STORAGE_KEY) : null;
    if (stored && SUPPORTED_LOCALES.includes(stored as Locale)) return stored as Locale;
  } catch {
    // localStorage unavailable in some test environments
  }
  return DEFAULT_LOCALE;
}

/** Persist a locale selection. */
export function writeStoredLocale(locale: Locale): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // ignore
  }
  _currentLocale = locale;
}

/** Get the currently active locale. */
export function getLocale(): Locale {
  return _currentLocale;
}

/** Set the active locale (does NOT persist; use writeStoredLocale for that). */
export function setLocale(locale: Locale): void {
  _currentLocale = locale;
}

/**
 * Translate a key to the current locale string, with optional parameter
 * substitution.
 *
 * @example
 *   t("tutorial.chapter", { n: 1, total: 3 }) → "Chapter 1 of 3"
 */
export function t(key: string, params?: Record<string, string | number>): string {
  const table = TRANSLATIONS[_currentLocale] ?? TRANSLATIONS[DEFAULT_LOCALE];
  let str = table[key] ?? TRANSLATIONS[DEFAULT_LOCALE][key] ?? key;
  if (params) {
    for (const [paramKey, value] of Object.entries(params)) {
      str = str.replaceAll(`{${paramKey}}`, String(value));
    }
  }
  return str;
}

/** All translation keys for the current locale. */
export function allKeys(): readonly string[] {
  return Object.keys(TRANSLATIONS[_currentLocale] ?? TRANSLATIONS[DEFAULT_LOCALE]);
}

/** Return the raw table for a locale (for testing). */
export function getTranslationTable(locale: Locale = DEFAULT_LOCALE): Record<string, string> {
  return TRANSLATIONS[locale] ?? {};
}
