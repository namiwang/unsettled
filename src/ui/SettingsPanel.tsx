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
  writeStoredLocale,
} from "../i18n";
import { t } from "../i18n";

interface SettingsPanelProps {
  /** Called after locale is changed so parent can trigger a re-render. */
  readonly onLocaleChange?: (locale: Locale) => void;
  /** Current reduced-motion preference. */
  readonly reducedMotion?: boolean;
  /** Called when the user toggles reduced-motion. */
  readonly onReducedMotionChange?: (value: boolean) => void;
}

export function SettingsPanel({
  onLocaleChange,
  reducedMotion = false,
  onReducedMotionChange,
}: SettingsPanelProps) {
  const [open, setOpen] = useState(false);
  const [locale, setLocaleState] = useState<Locale>(() => getLocale());

  const handleLocaleChange = (newLocale: Locale) => {
    writeStoredLocale(newLocale);
    setLocaleState(newLocale);
    onLocaleChange?.(newLocale);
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
        </div>
      )}
    </section>
  );
}
