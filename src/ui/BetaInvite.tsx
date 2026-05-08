import { useCallback, useState } from "react";

import { t } from "../i18n";

export const BETA_OPT_IN_STORAGE_KEY = "unsettled.beta.optIn.v1";

type BetaOptInChoice = boolean | null;

interface BetaInviteProps {
  readonly storage?: Storage | null;
  readonly onChoice?: (enabled: boolean) => void;
}

export function BetaInvite({ storage = safeLocalStorage(), onChoice }: BetaInviteProps) {
  const [choice, setChoice] = useState<BetaOptInChoice>(() => readBetaOptIn(storage));
  const choose = useCallback(
    (enabled: boolean) => {
      writeBetaOptIn(enabled, storage);
      setChoice(enabled);
      onChoice?.(enabled);
    },
    [onChoice, storage],
  );

  if (choice !== null) return null;

  return (
    <aside className="beta-invite" aria-label={t("beta.title")}>
      <strong>{t("beta.title")}</strong>
      <p>{t("beta.body")}</p>
      <div className="beta-invite__actions">
        <button type="button" onClick={() => choose(false)}>
          {t("beta.decline")}
        </button>
        <button type="button" onClick={() => choose(true)}>
          {t("beta.accept")}
        </button>
      </div>
    </aside>
  );
}

export function readBetaOptIn(storage: Storage | null = safeLocalStorage()): BetaOptInChoice {
  try {
    const value = storage?.getItem(BETA_OPT_IN_STORAGE_KEY);
    if (value === "1") return true;
    if (value === "0") return false;
  } catch {
    return null;
  }
  return null;
}

export function writeBetaOptIn(enabled: boolean, storage: Storage | null = safeLocalStorage()): void {
  try {
    storage?.setItem(BETA_OPT_IN_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage failures; opt-in remains session-local.
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
