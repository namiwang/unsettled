// @vitest-environment happy-dom
/**
 * SettingsPanel component — mount test (Finding 2 rework)
 *
 * Verifies that the locale switcher is rendered and wires through the
 * i18n helper. With only "en" available, the selector has one option.
 */

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  window.localStorage.clear();
  vi.restoreAllMocks();
});

async function mountSettingsPanel(props: {
  onLocaleChange?: (locale: string) => void;
  reducedMotion?: boolean;
  onReducedMotionChange?: (v: boolean) => void;
} = {}) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { SettingsPanel } = await import("../../src/ui/SettingsPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);

  flushSync(() => {
    root.render(React.createElement(SettingsPanel, props as never));
  });

  return container;
}

describe("SettingsPanel — locale switcher", () => {
  it("renders the settings trigger button", async () => {
    const container = await mountSettingsPanel();
    const trigger = container.querySelector('[data-testid="settings-panel-trigger"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toBeTruthy();
  });

  it("opens the popover on trigger click", async () => {
    const container = await mountSettingsPanel();
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="settings-panel-trigger"]',
    )!;

    expect(container.querySelector('[data-testid="settings-panel-popover"]')).toBeNull();

    await act(async () => {
      trigger.click();
    });

    expect(container.querySelector('[data-testid="settings-panel-popover"]')).not.toBeNull();
  });

  it("renders the locale <select> inside the popover", async () => {
    const container = await mountSettingsPanel();
    const trigger = container.querySelector<HTMLButtonElement>(
      '[data-testid="settings-panel-trigger"]',
    )!;

    await act(async () => {
      trigger.click();
    });

    const select = container.querySelector<HTMLSelectElement>(
      '[data-testid="settings-locale-select"]',
    );
    expect(select).not.toBeNull();
    expect(select!.tagName.toLowerCase()).toBe("select");
  });

  it("locale select has at least one option (en)", async () => {
    const container = await mountSettingsPanel();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="settings-panel-trigger"]')!.click();
    });

    const select = container.querySelector<HTMLSelectElement>(
      '[data-testid="settings-locale-select"]',
    )!;
    expect(select.options.length).toBeGreaterThanOrEqual(1);
    const optionValues = Array.from(select.options).map((o) => o.value);
    expect(optionValues).toContain("en");
  });

  it("calls onLocaleChange when locale is changed", async () => {
    const onLocaleChange = vi.fn();
    const container = await mountSettingsPanel({ onLocaleChange });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="settings-panel-trigger"]')!.click();
    });

    const select = container.querySelector<HTMLSelectElement>(
      '[data-testid="settings-locale-select"]',
    )!;

    await act(async () => {
      // Simulate a change event with "en" (the only available locale)
      select.value = "en";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // onLocaleChange should have been called with "en"
    expect(onLocaleChange).toHaveBeenCalledWith("en");
  });

  it("renders reduced-motion toggle when onReducedMotionChange is provided", async () => {
    const onReducedMotionChange = vi.fn();
    const container = await mountSettingsPanel({ onReducedMotionChange, reducedMotion: false });

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="settings-panel-trigger"]')!.click();
    });

    const checkbox = container.querySelector<HTMLInputElement>(
      '[data-testid="settings-reduced-motion"]',
    );
    expect(checkbox).not.toBeNull();
    expect(checkbox!.checked).toBe(false);
  });

  it("renders persistent controller rebinding controls", async () => {
    const container = await mountSettingsPanel();
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="settings-panel-trigger"]')!.click();
    });

    const actions = ["confirm", "cancel", "menuUp", "menuDown", "menuLeft", "menuRight"];
    for (const action of actions) {
      expect(
        container.querySelector<HTMLSelectElement>(`[data-testid="settings-gamepad-${action}"]`),
      ).not.toBeNull();
    }
    const confirm = container.querySelector<HTMLSelectElement>(
      '[data-testid="settings-gamepad-confirm"]',
    );
    expect(confirm).not.toBeNull();
    await act(async () => {
      confirm!.value = "2";
      confirm!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(window.localStorage.getItem("unsettled.gamepad.bindings.v1")).toContain('"confirm":2');
  });
});
