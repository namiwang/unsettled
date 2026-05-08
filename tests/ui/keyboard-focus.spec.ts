import { describe, expect, it } from "vitest";

import { DEFAULT_KEYMAP, detectConflicts, matchesBinding } from "../../src/ui/input/keymap";

describe("keymap — default registry", () => {
  it("has no conflicting bindings", () => {
    const conflicts = detectConflicts();
    expect(conflicts).toEqual([]);
  });

  it("every binding has a non-empty label and key", () => {
    for (const [name, binding] of Object.entries(DEFAULT_KEYMAP)) {
      expect(binding.label.length, `empty label for ${name}`).toBeGreaterThan(0);
      expect(binding.key.length, `empty key for ${name}`).toBeGreaterThan(0);
    }
  });

  it("all bindings have a valid category", () => {
    const validCategories = new Set(["game", "ui", "debug"]);
    for (const [name, binding] of Object.entries(DEFAULT_KEYMAP)) {
      expect(validCategories.has(binding.category), `invalid category for ${name}`).toBe(true);
    }
  });

  it("has game controls: pause, speed, build", () => {
    expect(DEFAULT_KEYMAP.pause.key).toBe(" ");
    expect(DEFAULT_KEYMAP.speedUp.key).toBe("=");
    expect(DEFAULT_KEYMAP.speedDown.key).toBe("-");
    expect(DEFAULT_KEYMAP.buildMenu.key).toBe("b");
  });

  it("has UI controls: close, arrow navigation", () => {
    expect(DEFAULT_KEYMAP.closeModal.key).toBe("Escape");
    expect(DEFAULT_KEYMAP.nextCitizen.key).toBe("ArrowRight");
    expect(DEFAULT_KEYMAP.prevCitizen.key).toBe("ArrowLeft");
    expect(DEFAULT_KEYMAP.nextBuilding.key).toBe("ArrowDown");
    expect(DEFAULT_KEYMAP.prevBuilding.key).toBe("ArrowUp");
  });

  it("saveGame binding has ctrl modifier", () => {
    expect(DEFAULT_KEYMAP.saveGame.modifiers?.ctrl).toBe(true);
  });
});

describe("keymap — matchesBinding", () => {
  function makeKeyEvent(key: string, options: Partial<KeyboardEventInit> = {}): KeyboardEvent {
    return new KeyboardEvent("keydown", { key, ...options });
  }

  it("matches a simple key binding", () => {
    const event = makeKeyEvent(" ");
    expect(matchesBinding(event, "pause")).toBe(true);
  });

  it("rejects a non-matching key", () => {
    const event = makeKeyEvent("a");
    expect(matchesBinding(event, "pause")).toBe(false);
  });

  it("matches a ctrl+key binding", () => {
    const event = makeKeyEvent("s", { ctrlKey: true });
    expect(matchesBinding(event, "saveGame")).toBe(true);
  });

  it("rejects ctrl+key when ctrl not held", () => {
    const event = makeKeyEvent("s", { ctrlKey: false });
    expect(matchesBinding(event, "saveGame")).toBe(false);
  });

  it("matches Escape for closeModal", () => {
    const event = makeKeyEvent("Escape");
    expect(matchesBinding(event, "closeModal")).toBe(true);
  });
});
