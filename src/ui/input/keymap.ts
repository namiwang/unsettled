/**
 * Central keyboard shortcut registry — Phase 6.1
 *
 * All default shortcuts live here. This registry is read-only at runtime;
 * user remapping is deferred to the phase 6.6 accessibility pass.
 *
 * Keys use the KeyboardEvent.key convention ("b", "Escape", " ", etc.)
 * or KeyboardEvent.code where key is ambiguous across layouts.
 */

export interface KeyBinding {
  /** Human-readable label for display in settings / tooltips. */
  readonly label: string;
  /** The keyboard key string (KeyboardEvent.key). */
  readonly key: string;
  /** Optional modifier requirement. */
  readonly modifiers?: {
    readonly ctrl?: boolean;
    readonly shift?: boolean;
    readonly alt?: boolean;
  };
  /** Functional category. */
  readonly category: "game" | "ui" | "debug";
}

/** The central default keymap. Add new bindings here, not in component code. */
export const DEFAULT_KEYMAP = {
  pause: {
    label: "Pause / Play",
    key: " ",
    category: "game",
  },
  speedUp: {
    label: "Faster",
    key: "=",
    category: "game",
  },
  speedDown: {
    label: "Slower",
    key: "-",
    category: "game",
  },
  buildMenu: {
    label: "Build menu",
    key: "b",
    category: "game",
  },
  closeModal: {
    label: "Close / Cancel",
    key: "Escape",
    category: "ui",
  },
  nextCitizen: {
    label: "Next citizen",
    key: "ArrowRight",
    category: "ui",
  },
  prevCitizen: {
    label: "Previous citizen",
    key: "ArrowLeft",
    category: "ui",
  },
  nextBuilding: {
    label: "Next building",
    key: "ArrowDown",
    category: "ui",
  },
  prevBuilding: {
    label: "Previous building",
    key: "ArrowUp",
    category: "ui",
  },
  saveGame: {
    label: "Save",
    key: "s",
    modifiers: { ctrl: true },
    category: "ui",
  },
  tutorialSkip: {
    label: "Skip tutorial",
    key: "F1",
    category: "ui",
  },
  devOverlay: {
    label: "Dev overlay",
    key: "`",
    category: "debug",
  },
} as const satisfies Record<string, KeyBinding>;

export type KeymapKey = keyof typeof DEFAULT_KEYMAP;

/**
 * Test whether a keyboard event matches a named binding.
 * Modifier check: if binding.modifiers.ctrl is true the event ctrlKey must
 * also be true; if undefined, the modifier state is not checked.
 */
export function matchesBinding(event: KeyboardEvent, name: KeymapKey): boolean {
  const binding = DEFAULT_KEYMAP[name] as KeyBinding;
  if (event.key !== binding.key) return false;
  const mods = binding.modifiers ?? {};
  if (mods.ctrl !== undefined && event.ctrlKey !== mods.ctrl) return false;
  if (mods.shift !== undefined && event.shiftKey !== mods.shift) return false;
  if (mods.alt !== undefined && event.altKey !== mods.alt) return false;
  return true;
}

/**
 * Detect conflicting bindings (same key + same modifiers).
 * Returns an array of [nameA, nameB] pairs that share a binding.
 * The default keymap must have no conflicts.
 */
export function detectConflicts(): Array<[KeymapKey, KeymapKey]> {
  const entries = Object.entries(DEFAULT_KEYMAP) as Array<[KeymapKey, KeyBinding]>;
  const conflicts: Array<[KeymapKey, KeymapKey]> = [];

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const [nameA, bindingA] = entries[i]!;
      const [nameB, bindingB] = entries[j]!;
      const modsA = (bindingA as KeyBinding).modifiers ?? {};
      const modsB = (bindingB as KeyBinding).modifiers ?? {};
      if (
        bindingA.key === bindingB.key &&
        !!modsA.ctrl === !!modsB.ctrl &&
        !!modsA.shift === !!modsB.shift &&
        !!modsA.alt === !!modsB.alt
      ) {
        conflicts.push([nameA, nameB]);
      }
    }
  }

  return conflicts;
}
