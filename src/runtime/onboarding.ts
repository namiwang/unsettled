/**
 * Onboarding detection — Phase 6.1
 *
 * Checks IndexedDB for existing saves to determine whether this is a
 * first-time boot. On first boot, the tutorial is opened automatically.
 * On returning boots, the save list is shown.
 *
 * This module is a thin async utility; no sim code runs here.
 */

import { createIndexedDbPersistenceAdapter } from "../engine/persistence";

const adapter = createIndexedDbPersistenceAdapter();

export type OnboardingDecision =
  | { readonly kind: "tutorial" }
  | { readonly kind: "saves"; readonly saveCount: number };

/**
 * Inspect IndexedDB and decide whether to open tutorial or save list.
 * Takes ~100 ms for the IDB scan. Awaits fully before returning.
 */
export async function detectOnboardingState(): Promise<OnboardingDecision> {
  try {
    const [saves, autosaves] = await Promise.all([
      adapter.listSaves(),
      adapter.listAutosaves(),
    ]);
    const total = saves.length + autosaves.length;
    if (total === 0) return { kind: "tutorial" };
    return { kind: "saves", saveCount: total };
  } catch {
    // If IDB is unavailable (e.g. private browsing), default to tutorial
    return { kind: "tutorial" };
  }
}

/**
 * Check synchronously if a tutorial-suppression flag is set.
 * This lets returning users who cleared saves skip the auto-tutorial.
 */
const SKIP_TUTORIAL_KEY = "unsettled:skipAutoTutorial";

export function hasSuppressedAutoTutorial(): boolean {
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(SKIP_TUTORIAL_KEY) === "1"
    );
  } catch {
    return false;
  }
}

export function suppressAutoTutorial(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SKIP_TUTORIAL_KEY, "1");
    }
  } catch {
    // ignore
  }
}

export function clearSuppressAutoTutorial(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(SKIP_TUTORIAL_KEY);
    }
  } catch {
    // ignore
  }
}
