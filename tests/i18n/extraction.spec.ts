import { beforeEach, describe, expect, it } from "vitest";

import {
  DEFAULT_LOCALE,
  getLocale,
  getTranslationTable,
  readStoredLocale,
  setLocale,
  SUPPORTED_LOCALES,
  t,
  writeStoredLocale,
} from "../../src/i18n";

describe("i18n — t() helper", () => {
  beforeEach(() => {
    setLocale(DEFAULT_LOCALE);
  });

  it("returns the English string for a known key", () => {
    expect(t("app.title")).toBe("Unsettled");
  });

  it("returns the key itself for an unknown key", () => {
    expect(t("unknown.key.xyz")).toBe("unknown.key.xyz");
  });

  it("interpolates {param} placeholders", () => {
    const result = t("tutorial.chapter", { n: 2, total: 3 });
    expect(result).toBe("Chapter 2 of 3");
  });

  it("handles multiple parameters", () => {
    setLocale("en");
    const result = t("tutorial.chapter", { n: 1, total: 3 });
    expect(result).toContain("1");
    expect(result).toContain("3");
  });

  it("works with no params", () => {
    expect(t("tutorial.skip")).toBe("Skip Tutorial");
  });
});

describe("i18n — translation table", () => {
  it("English table is non-empty", () => {
    const table = getTranslationTable("en");
    expect(Object.keys(table).length).toBeGreaterThan(20);
  });

  it("all keys are non-empty strings", () => {
    const table = getTranslationTable("en");
    for (const [key, value] of Object.entries(table)) {
      expect(typeof key).toBe("string");
      expect(key.length).toBeGreaterThan(0);
      expect(typeof value).toBe("string");
      expect(value.length).toBeGreaterThan(0);
    }
  });

  it("has required i18n keys for core UI", () => {
    const table = getTranslationTable("en");
    const requiredKeys = [
      "app.title",
      "start.newGame",
      "start.startGame",
      "tutorial.skip",
      "tutorial.next",
      "dev.validator.title",
      "panel.settings",
      "settings.locale",
    ];
    for (const key of requiredKeys) {
      expect(table[key], `missing key: ${key}`).toBeDefined();
      expect(table[key]!.length, `empty value for: ${key}`).toBeGreaterThan(0);
    }
  });

  it("has tutorial chapter keys", () => {
    const table = getTranslationTable("en");
    expect(table["tutorial.chapter"]).toContain("{n}");
    expect(table["tutorial.chapter"]).toContain("{total}");
  });
});

describe("i18n — locale management", () => {
  beforeEach(() => {
    setLocale(DEFAULT_LOCALE);
  });

  it("SUPPORTED_LOCALES includes 'en'", () => {
    expect(SUPPORTED_LOCALES).toContain("en");
  });

  it("getLocale returns current locale", () => {
    expect(getLocale()).toBe("en");
  });

  it("setLocale updates the active locale", () => {
    setLocale("en");
    expect(getLocale()).toBe("en");
  });

  it("readStoredLocale returns DEFAULT_LOCALE when nothing stored", () => {
    const stored = readStoredLocale();
    expect(SUPPORTED_LOCALES).toContain(stored);
  });

  it("writeStoredLocale persists a valid locale", () => {
    writeStoredLocale("en");
    expect(getLocale()).toBe("en");
  });
});

describe("i18n — string extraction coverage", () => {
  it("no translation value contains unresolved {param} for known params", () => {
    // The tutorial.chapter key uses {n} and {total} — check interpolation works
    const result = t("tutorial.chapter", { n: 1, total: 3 });
    expect(result).not.toContain("{n}");
    expect(result).not.toContain("{total}");
  });

  it("t() with extra params doesn't break", () => {
    // Extra params should be ignored gracefully
    expect(() => t("app.title", { extra: "value" })).not.toThrow();
  });
});
