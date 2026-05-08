import { useState } from "react";

import { t } from "../../i18n";
import { NewGame, type ScenarioPreset } from "../NewGame";
import { Icon } from "./Icon";

type ScreenView = "home" | "new-game";

interface StartScreenProps {
  readonly hasSaves: boolean;
  readonly onNewGame: (preset: ScenarioPreset) => void;
  readonly onLoadGame?: () => void;
  readonly autoOpenNewGame?: boolean;
}

export function StartScreen({
  hasSaves,
  onNewGame,
  onLoadGame,
  autoOpenNewGame = false,
}: StartScreenProps) {
  const [view, setView] = useState<ScreenView>(autoOpenNewGame ? "new-game" : "home");

  if (view === "new-game") {
    return (
      <div className="start-screen">
        {hasSaves ? (
          <NewGame
            onStart={onNewGame}
            onBack={() => setView("home")}
          />
        ) : (
          <NewGame onStart={onNewGame} />
        )}
      </div>
    );
  }

  return (
    <div className="start-screen" role="main">
      {/* eslint-disable-next-line no-restricted-syntax -- a11y skip link; always English per WCAG guidance */}
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>

      <div className="start-screen__content" id="main-content">
        <h1 className="start-screen__title">{t("app.title")}</h1>

        <nav className="start-screen__menu" aria-label="Main menu">
          <button
            type="button"
            className="start-screen__btn start-screen__btn--primary"
            onClick={() => setView("new-game")}
          >
            <Icon name="build" />
            {t("start.newGame")}
          </button>

          {hasSaves && onLoadGame && (
            <button
              type="button"
              className="start-screen__btn"
              onClick={onLoadGame}
            >
              <Icon name="load" />
              {t("start.loadGame")}
            </button>
          )}

          <button
            type="button"
            className="start-screen__btn"
            onClick={() => setView("new-game")}
          >
            <Icon name="home" />
            {t("start.tutorial")}
          </button>
        </nav>
      </div>
    </div>
  );
}
