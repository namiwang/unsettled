/**
 * Settings panel — Phase 6.1 (locale switcher + reduced-motion)
 *
 * Visible to all users (not dev-only). Provides locale selector and
 * reduced-motion preference. Currently only "en" is available; additional
 * locales are deferred to Phase 6.5+ reach backlog.
 */

import { useState } from "react";

import {
  getLocale,
  type Locale,
  SUPPORTED_LOCALES,
  t,
  writeStoredLocale,
} from "../i18n";
import {
  type GamepadBindings,
  type GamepadButtonAction,
  readStoredGamepadBindings,
  writeStoredGamepadBindings,
} from "./input/gamepad";

interface SettingsPanelProps {
  /** Called after locale is changed so parent can trigger a re-render. */
  readonly onLocaleChange?: (locale: Locale) => void;
  /** Current reduced-motion preference. */
  readonly reducedMotion?: boolean;
  /** Called when the user toggles reduced-motion. */
  readonly onReducedMotionChange?: (value: boolean) => void;
}

const GAMEPAD_BINDING_FIELDS: readonly {
  readonly action: GamepadButtonAction;
  readonly labelKey: string;
}[] = [
  { action: "confirm", labelKey: "settings.gamepad.confirm" },
  { action: "cancel", labelKey: "settings.gamepad.cancel" },
  { action: "menuUp", labelKey: "settings.gamepad.menuUp" },
  { action: "menuDown", labelKey: "settings.gamepad.menuDown" },
  { action: "menuLeft", labelKey: "settings.gamepad.menuLeft" },
  { action: "menuRight", labelKey: "settings.gamepad.menuRight" },
];

export function SettingsPanel({
  onLocaleChange,
  reducedMotion = false,
  onReducedMotionChange,
}: SettingsPanelProps) {
  const [open, setOpen] = useState(false);
  const [locale, setLocaleState] = useState<Locale>(() => getLocale());
  const [gamepadBindings, setGamepadBindings] = useState<GamepadBindings>(() =>
    typeof window === "undefined"
      ? readStoredGamepadBindings(null)
      : readStoredGamepadBindings(window.localStorage),
  );

  const handleLocaleChange = (newLocale: Locale) => {
    writeStoredLocale(newLocale);
    setLocaleState(newLocale);
    onLocaleChange?.(newLocale);
  };

  const handleGamepadBindingChange = (action: keyof GamepadBindings, value: string) => {
    const next = { ...gamepadBindings, [action]: Number(value) };
    setGamepadBindings(next);
    if (typeof window !== "undefined") writeStoredGamepadBindings(window.localStorage, next);
  };

  return (
    <section className="settings-panel" aria-label={t("panel.settings")}>
      <button
        type="button"
        className="settings-panel__trigger"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        data-testid="settings-panel-trigger"
      >
        {t("panel.settings")}
      </button>

      {open && (
        <div className="settings-panel__popover" data-testid="settings-panel-popover">
          <label className="settings-panel__field">
            <span className="settings-panel__label">{t("settings.locale")}</span>
            <select
              className="settings-panel__select"
              value={locale}
              onChange={(event) => handleLocaleChange(event.target.value as Locale)}
              data-testid="settings-locale-select"
              aria-label={t("settings.locale")}
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </label>

          {onReducedMotionChange !== undefined && (
            <label className="settings-panel__field settings-panel__field--checkbox">
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(event) => onReducedMotionChange(event.target.checked)}
                data-testid="settings-reduced-motion"
              />
              <span className="settings-panel__label">{t("settings.reducedMotion")}</span>
            </label>
          )}

          <fieldset className="settings-panel__fieldset">
            <legend>{t("settings.gamepad")}</legend>
            {GAMEPAD_BINDING_FIELDS.map(({ action, labelKey }) => (
              <GamepadBindingSelect
                key={action}
                action={action}
                label={t(labelKey)}
                value={gamepadBindings[action]}
                onChange={(value) => handleGamepadBindingChange(action, value)}
              />
            ))}
          </fieldset>
        </div>
      )}
    </section>
  );
}

function GamepadBindingSelect({
  action,
  label,
  value,
  onChange,
}: {
  readonly action: GamepadButtonAction;
  readonly label: string;
  readonly value: number;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="settings-panel__field">
      <span className="settings-panel__label">{label}</span>
      <select
        className="settings-panel__select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        data-testid={`settings-gamepad-${action}`}
      >
        {Array.from({ length: 16 }, (_, index) => (
          <option key={index} value={index}>
            {t("settings.gamepad.button", { n: index })}
          </option>
        ))}
      </select>
    </label>
  );
}
