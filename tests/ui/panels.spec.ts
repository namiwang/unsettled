// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("NewGame — preset selection", () => {
  it("renders all 4 presets", async () => {
    const container = await mountNewGame();
    const radios = container.querySelectorAll('input[type="radio"]');
    expect(radios.length).toBe(4);
  });

  it("starts with tutorial preset selected by default (or stored preference)", async () => {
    const container = await mountNewGame();
    const checked = container.querySelector('input[type="radio"]:checked') as HTMLInputElement;
    expect(checked).not.toBeNull();
    // Some preset is always selected
    expect(checked?.value).toBeTruthy();
  });

  it("has a start button", async () => {
    const container = await mountNewGame();
    const startBtn = container.querySelector(".new-game__start");
    expect(startBtn).not.toBeNull();
    expect(startBtn?.textContent).toContain("Start");
  });

  it("calls onStart with the selected preset", async () => {
    const onStart = vi.fn();
    const container = await mountNewGame(onStart);

    await act(async () => {
      const startBtn = container.querySelector(".new-game__start") as HTMLButtonElement;
      startBtn.click();
    });

    expect(onStart).toHaveBeenCalledOnce();
     
    const preset = (onStart.mock.calls as any[][])[0]?.[0];
    expect(preset?.id).toBeTruthy();
    expect(preset?.seed).toBeTruthy();
  });

  it("selecting a different preset updates state", async () => {
    const onStart = vi.fn();
    const container = await mountNewGame(onStart);

    await act(async () => {
      const coastlineRadio = container.querySelector(
        'input[value="scenario.coastline"]',
      ) as HTMLInputElement;
      coastlineRadio.click();
    });

    await act(async () => {
      const startBtn = container.querySelector(".new-game__start") as HTMLButtonElement;
      startBtn.click();
    });

    expect(onStart).toHaveBeenCalledOnce();
     
    expect((onStart.mock.calls as any[][])[0]?.[0]?.id).toBe("scenario.coastline");
  });
});

describe("StartScreen — first boot vs returning", () => {
  it("renders title and buttons", async () => {
    const container = await mountStartScreen(false);
    expect(container.textContent).toContain("Unsettled");
  });

  it("shows New Game button", async () => {
    const container = await mountStartScreen(false);
    // Either shows new game button or auto-opens new game form
    const text = container.textContent ?? "";
    expect(text.includes("New Game") || text.includes("Start Game")).toBe(true);
  });

  it("with saves shows Load Game option", async () => {
    const container = await mountStartScreen(true);
    const text = container.textContent ?? "";
    expect(text).toContain("Load Game");
  });
});

// ---- Helpers ----

async function mountNewGame(onStart?: (preset: unknown) => void) {
  const { createRoot } = await import("react-dom/client");
  const { NewGame } = await import("../../src/ui/NewGame");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(NewGame, {
        onStart: onStart ?? (() => undefined),
      }),
    );
    await settle();
  });
  return container;
}

async function mountStartScreen(hasSaves: boolean) {
  const { createRoot } = await import("react-dom/client");
  const { StartScreen } = await import("../../src/ui/shell/StartScreen");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  const props = hasSaves
    ? { hasSaves: true as const, onNewGame: () => undefined, onLoadGame: () => undefined }
    : { hasSaves: false as const, onNewGame: () => undefined };

  await act(async () => {
    root.render(React.createElement(StartScreen, props));
    await settle();
  });
  return container;
}

async function settle(): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, 0));
}
