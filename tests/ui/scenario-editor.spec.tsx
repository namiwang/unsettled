// @vitest-environment happy-dom

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildScenarioManifest,
  buildScenarioShareUrl,
  DEFAULT_SCENARIO_EDITOR_SETTINGS,
  exportScenarioManifestJson,
  parseScenarioShareFragment,
  type ScenarioManifest,
} from "../../src/runtime/scenario";
import { SCENARIO_EDITOR_STORAGE_KEY } from "../../src/ui/ScenarioEditor";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  window.localStorage.clear();
  try {
    window.history.replaceState(null, "", "/");
  } catch {
    window.location.hash = "";
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("ScenarioEditor", () => {
  it("renders from the main menu", async () => {
    const container = await mountStartScreen();
    const editorButton = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Editor",
    ) as HTMLButtonElement;

    await act(async () => {
      editorButton.click();
      await settle();
    });

    expect(container.textContent).toContain("Scenario Editor");
    expect(container.querySelector("#scenario-editor-seed")).not.toBeNull();
  });

  it("updates the live preview and JSON when settings change", async () => {
    const container = await mountScenarioEditor();
    const seedInput = container.querySelector<HTMLInputElement>("#scenario-editor-seed")!;
    const json = container.querySelector<HTMLTextAreaElement>("#scenario-editor-json")!;
    const minimap = container.querySelector<SVGSVGElement>(".scenario-editor__minimap")!;

    expect(json.value).toContain('"climate": "temperate"');
    const originalSeed = minimap.getAttribute("data-seed");

    await setInput(seedInput, "2468");

    expect(json.value).toContain('"seed": "2468"');
    expect(minimap.getAttribute("data-seed")).not.toBe(originalSeed);
  });

  it("saves JSON, loads it, and plays with the saved settings", async () => {
    const onPlay = vi.fn<(manifest: ScenarioManifest) => void>();
    const container = await mountScenarioEditor(onPlay);

    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!, "13579");
    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-logs")!, "20");
    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-food")!, "25");
    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-herbs")!, "7");
    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-citizens")!, "3");
    await setInput(container.querySelector<HTMLInputElement>(".scenario-editor__age input")!, "1");
    await setSelect(
      container.querySelector<HTMLSelectElement>("#scenario-editor-climate")!,
      "continental",
    );

    await clickButton(container, "Save JSON");
    const saved = window.localStorage.getItem(SCENARIO_EDITOR_STORAGE_KEY);
    expect(saved).toContain('"seed": "13579"');
    expect(saved).toContain('"climate": "continental"');

    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!, "42");
    await clickButton(container, "Load saved");
    expect(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!.value).toBe("13579");

    await clickButton(container, "Play scenario");
    expect(onPlay).toHaveBeenCalledOnce();
    const manifest = onPlay.mock.calls[0]?.[0];
    expect(manifest).toMatchObject({
      seed: "13579",
      climate: "continental",
      citizens: 3,
      citizenAges: [1, 2, 3],
      startingStock: {
        "resource.log": 20,
        "resource.berry": 25,
        "resource.herbs": 7,
      },
    });
  });

  it("exports JSON, imports a file, and creates a loadable share URL", async () => {
    const createObjectURL = vi.fn(() => "blob:scenario-json");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(window.URL, "createObjectURL", {
      configurable: true,
      value: createObjectURL,
    });
    Object.defineProperty(window.URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectURL,
    });
    const clickedDownloads: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function clickDownload(
      this: HTMLAnchorElement,
    ) {
      clickedDownloads.push(`${this.download}:${this.href}`);
    });

    const container = await mountScenarioEditor();
    await setInput(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!, "13579");

    await clickButton(container, "Export JSON");
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:scenario-json");
    expect(clickedDownloads).toEqual(["scenario.json:blob:scenario-json"]);

    const imported = buildScenarioManifest(
      {
        ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
        seed: "8642",
        climate: "maritime",
        startingResources: { logs: 11, food: 22, herbs: 3 },
      },
      "base@test",
    );
    await importFile(container, exportScenarioManifestJson(imported));
    expect(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!.value).toBe("8642");
    expect(container.querySelector<HTMLSelectElement>("#scenario-editor-climate")!.value).toBe(
      "maritime",
    );

    await clickButton(container, "Share URL");
    const shareInput = container.querySelector<HTMLInputElement>("#scenario-editor-share-url")!;
    const parsed = parseScenarioShareFragment(window.location.hash);
    expect(shareInput.value).toContain("#scenario=");
    expect(window.location.hash).toContain("scenario=");
    expect(parsed?.ok).toBe(true);
    if (!parsed?.ok) throw new Error("share URL did not parse");
    expect(parsed.manifest).toMatchObject({ seed: "8642", climate: "maritime" });
  });

  it("warns when the generated share URL exceeds the configured cap", async () => {
    const container = await mountScenarioEditor(vi.fn(), { shareUrlLimit: 10 });

    await clickButton(container, "Share URL");

    expect(container.textContent).toContain("URLs over 10 may not open");
  });

  it("opens the editor with a scenario from the URL fragment on visit", async () => {
    const manifest = buildScenarioManifest(
      {
        ...DEFAULT_SCENARIO_EDITOR_SETTINGS,
        seed: "777",
        climate: "alpine",
        citizenCount: 2,
        citizenAges: [4, 11],
      },
      "base@test",
    );
    const share = buildScenarioShareUrl(manifest, window.location.href);
    window.history.replaceState(null, "", share.url);

    const container = await mountStartScreen();

    expect(container.textContent).toContain("Scenario Editor");
    expect(container.querySelector<HTMLInputElement>("#scenario-editor-seed")!.value).toBe("777");
    expect(container.querySelector<HTMLSelectElement>("#scenario-editor-climate")!.value).toBe(
      "alpine",
    );
    expect(container.textContent).toContain("Shared scenario loaded from the URL.");
  });
});

async function mountScenarioEditor(
  onPlay = vi.fn(),
  extraProps: any = {},
) {
  const { createRoot } = await import("react-dom/client");
  const { ScenarioEditor } = await import("../../src/ui/ScenarioEditor");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(ScenarioEditor, {
        contentVersion: "base@test",
        onPlay,
        ...extraProps,
      }),
    );
    await settle();
  });
  return container;
}

async function mountStartScreen() {
  const { createRoot } = await import("react-dom/client");
  const { StartScreen } = await import("../../src/ui/shell/StartScreen");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  await act(async () => {
    root.render(
      React.createElement(StartScreen, {
        hasSaves: false,
        onNewGame: () => undefined,
        onPlayScenario: () => undefined,
        scenarioContentVersion: "base@test",
      }),
    );
    await settle();
  });
  return container;
}

async function clickButton(container: HTMLElement, text: string): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent?.trim() === text,
  ) as HTMLButtonElement;
  expect(button).toBeDefined();
  await act(async () => {
    button.click();
    await settle();
  });
}

async function setInput(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
}

async function setSelect(select: HTMLSelectElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(select, value);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
}

async function importFile(container: HTMLElement, json: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>("#scenario-editor-import")!;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [new File([json], "scenario.json", { type: "application/json" })],
  });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  });
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
