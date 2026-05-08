// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearSuppressAutoTutorial,
  detectOnboardingState,
  hasSuppressedAutoTutorial,
  suppressAutoTutorial,
} from "../../src/runtime/onboarding";

afterEach(() => {
  clearSuppressAutoTutorial();
  vi.restoreAllMocks();
});

describe("onboarding — suppressAutoTutorial flag", () => {
  it("hasSuppressedAutoTutorial is false by default", () => {
    clearSuppressAutoTutorial();
    expect(hasSuppressedAutoTutorial()).toBe(false);
  });

  it("suppressAutoTutorial sets the flag", () => {
    suppressAutoTutorial();
    expect(hasSuppressedAutoTutorial()).toBe(true);
  });

  it("clearSuppressAutoTutorial unsets the flag", () => {
    suppressAutoTutorial();
    clearSuppressAutoTutorial();
    expect(hasSuppressedAutoTutorial()).toBe(false);
  });
});

describe("onboarding — detectOnboardingState", () => {
  it("returns tutorial decision when no saves exist", async () => {
    // With fake-indexeddb in test env, IDB should be empty
    // The function catches errors and returns 'tutorial' by default
    const result = await detectOnboardingState();
    expect(result.kind).toBe("tutorial");
  });
});
