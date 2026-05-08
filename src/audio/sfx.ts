export const SFX_EVENT_KINDS = ["chop", "build", "eat", "season-change", "alert"] as const;
export type SfxEventKind = (typeof SFX_EVENT_KINDS)[number];

export interface SfxDefinition {
  readonly event: SfxEventKind;
  readonly name: string;
  readonly label: string;
  readonly cooldownTicks: number;
}

export const SFX_BANK: Record<SfxEventKind, SfxDefinition> = {
  chop: { event: "chop", name: "sfx.chop", label: "Chop", cooldownTicks: 2 },
  build: { event: "build", name: "sfx.build", label: "Build", cooldownTicks: 3 },
  eat: { event: "eat", name: "sfx.eat", label: "Eat", cooldownTicks: 4 },
  "season-change": {
    event: "season-change",
    name: "sfx.season-change",
    label: "Season change",
    cooldownTicks: 20,
  },
  alert: { event: "alert", name: "sfx.alert", label: "Alert", cooldownTicks: 10 },
};

export function sfxNameForEvent(event: SfxEventKind): string {
  return SFX_BANK[event].name;
}
