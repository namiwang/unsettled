import { lazy, Suspense, useState } from "react";

import type { ContentRegistry, LoadedContentPack } from "../../content";
import type { PersistenceAdapter } from "../../engine/persistence";
import { t } from "../../i18n";
import { parseScenarioShareFragment, type ScenarioManifest } from "../../runtime/scenario";
import { BetaInvite } from "../BetaInvite";
import { FeedbackForm } from "../FeedbackForm";
import { ModManager } from "../ModManager";
import { NewGame, type ScenarioPreset } from "../NewGame";
import { ScenarioEditor } from "../ScenarioEditor";
import { Icon } from "./Icon";

const PackEditor = lazy(() =>
  import("../../devtools/PackEditor").then((module) => ({ default: module.PackEditor })),
);

type ScreenView = "home" | "new-game" | "editor" | "mods" | "pack-editor";

interface StartScreenProps {
  readonly hasSaves: boolean;
  readonly onNewGame: (preset: ScenarioPreset) => void;
  readonly onLoadGame?: () => void;
  readonly onLoadDemo?: () => void;
  readonly onPlayScenario?: (manifest: ScenarioManifest) => void;
  readonly onBetaOptInChange?: (enabled: boolean) => void;
  readonly feedbackEndpoint?: string;
  readonly scenarioContentVersion?: string;
  readonly autoOpenNewGame?: boolean;
  readonly modAdapter?: PersistenceAdapter;
  readonly modRegistry?: ContentRegistry | null;
  readonly installedPacks?: readonly LoadedContentPack[];
  readonly onInstalledPacksChange?: (packs: readonly LoadedContentPack[]) => void;
}

export function StartScreen({
  hasSaves,
  onNewGame,
  onLoadGame,
  onLoadDemo,
  onPlayScenario,
  onBetaOptInChange,
  feedbackEndpoint,
  scenarioContentVersion = "base@0.0.0",
  autoOpenNewGame = false,
  modAdapter,
  modRegistry = null,
  installedPacks = [],
  onInstalledPacksChange,
}: StartScreenProps) {
  const [sharedScenario] = useState<ScenarioManifest | null>(readScenarioFromUrl);
  const [view, setView] = useState<ScreenView>(() =>
    sharedScenario ? "editor" : autoOpenNewGame ? "new-game" : "home",
  );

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

  if (view === "editor") {
    return (
      <div className="start-screen start-screen--editor">
        <ScenarioEditor
          contentVersion={scenarioContentVersion}
          initialManifest={sharedScenario}
          onPlay={onPlayScenario ?? (() => undefined)}
          canPlay={!!onPlayScenario}
          onBack={() => setView("home")}
        />
      </div>
    );
  }

  if (view === "mods" && modAdapter && onInstalledPacksChange) {
    return (
      <div className="start-screen start-screen--editor">
        <ModManager
          adapter={modAdapter}
          registry={modRegistry}
          packs={installedPacks}
          onPacksChange={onInstalledPacksChange}
          onBack={() => setView("home")}
        />
      </div>
    );
  }

  if (view === "pack-editor" && modAdapter && onInstalledPacksChange) {
    return (
      <div className="start-screen start-screen--editor">
        <Suspense fallback={<p className="start-screen__loading">{t("app.loading")}</p>}>
          <PackEditor
            adapter={modAdapter}
            registry={modRegistry}
            packs={installedPacks}
            onPacksChange={onInstalledPacksChange}
            onBack={() => setView("home")}
          />
        </Suspense>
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
        <p className="start-screen__tagline">{t("landing.tagline")}</p>
        <p className="start-screen__summary">{t("landing.summary")}</p>

        <nav className="start-screen__menu" aria-label="Main menu">
          <button
            type="button"
            className="start-screen__btn start-screen__btn--primary"
            onClick={() => setView("new-game")}
          >
            <Icon name="build" />
            {t("landing.play")}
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

          {onLoadDemo && (
            <button type="button" className="start-screen__btn" onClick={onLoadDemo}>
              <Icon name="load" />
              {t("landing.demo")}
            </button>
          )}

          <button
            type="button"
            className="start-screen__btn"
            onClick={() => setView("new-game")}
          >
            <Icon name="build" />
            {t("start.newGame")}
          </button>

          <button
            type="button"
            className="start-screen__btn"
            onClick={() => setView("editor")}
          >
            <Icon name="build" />
            {t("editor.menu")}
          </button>

          {modAdapter && onInstalledPacksChange && (
            <button
              type="button"
              className="start-screen__btn"
              onClick={() => setView("mods")}
            >
              <Icon name="load" />
              {t("mods.menu")}
            </button>
          )}

          {modAdapter && onInstalledPacksChange && (
            <button
              type="button"
              className="start-screen__btn"
              onClick={() => setView("pack-editor")}
            >
              <Icon name="build" />
              {t("mods.editor.menu")}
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
          <FeedbackForm {...(feedbackEndpoint !== undefined ? { endpoint: feedbackEndpoint } : {})} />
        </nav>
        <BetaInvite {...(onBetaOptInChange ? { onChoice: onBetaOptInChange } : {})} />
      </div>
    </div>
  );
}

function readScenarioFromUrl(): ScenarioManifest | null {
  try {
    if (typeof window === "undefined") return null;
    const parsed = parseScenarioShareFragment(window.location.hash);
    return parsed?.ok ? parsed.manifest : null;
  } catch {
    return null;
  }
}
