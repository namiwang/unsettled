import { useState } from "react";

import { t } from "../i18n";
import { Icon } from "./shell/Icon";

export interface ScenarioPreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly seed: string;
  readonly isTutorial?: boolean;
}

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: "scenario.tutorial",
    name: t("preset.tutorial"),
    description: t("preset.tutorial.desc"),
    seed: "42",
    isTutorial: true,
  },
  {
    id: "scenario.valley",
    name: t("preset.valley"),
    description: t("preset.valley.desc"),
    seed: "777",
  },
  {
    id: "scenario.plains",
    name: t("preset.plains"),
    description: t("preset.plains.desc"),
    seed: "1337",
  },
  {
    id: "scenario.coastline",
    name: t("preset.coastline"),
    description: t("preset.coastline.desc"),
    seed: "9001",
  },
];

const PRESET_STORAGE_KEY = "unsettled:lastPreset";

export function readStoredPreset(): string {
  try {
    return (typeof localStorage !== "undefined" && localStorage.getItem(PRESET_STORAGE_KEY)) || SCENARIO_PRESETS[0]!.id;
  } catch {
    return SCENARIO_PRESETS[0]!.id;
  }
}

export function writeStoredPreset(presetId: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(PRESET_STORAGE_KEY, presetId);
    }
  } catch {
    // ignore
  }
}

interface NewGameProps {
  readonly onStart: (preset: ScenarioPreset) => void;
  readonly onBack?: () => void;
}

export function NewGame({ onStart, onBack }: NewGameProps) {
  const [selectedId, setSelectedId] = useState<string>(() => readStoredPreset());

  const selected = SCENARIO_PRESETS.find((p) => p.id === selectedId) ?? SCENARIO_PRESETS[0]!;

  const handleStart = () => {
    writeStoredPreset(selected.id);
    onStart(selected);
  };

  return (
    <section className="new-game" aria-label={t("start.selectPreset")}>
      <header className="new-game__head">
        <h2>{t("start.selectPreset")}</h2>
      </header>

      <div className="new-game__presets" role="radiogroup" aria-label={t("start.selectPreset")}>
        {SCENARIO_PRESETS.map((preset) => (
          <label
            key={preset.id}
            className={
              "new-game__preset" + (preset.id === selectedId ? " new-game__preset--selected" : "")
            }
          >
            <input
              type="radio"
              name="scenario-preset"
              value={preset.id}
              checked={preset.id === selectedId}
              onChange={() => setSelectedId(preset.id)}
              className="new-game__radio"
            />
            <span className="new-game__preset-name">
              {preset.isTutorial && <Icon name="home" label="Tutorial" />}
              {preset.name}
            </span>
            <span className="new-game__preset-desc">{preset.description}</span>
          </label>
        ))}
      </div>

      <div className="new-game__actions">
        {onBack && (
          <button type="button" className="new-game__back" onClick={onBack}>
            {t("start.back")}
          </button>
        )}
        <button type="button" className="new-game__start" onClick={handleStart}>
          <Icon name="play" />
          {t("start.startGame")}
        </button>
      </div>
    </section>
  );
}
