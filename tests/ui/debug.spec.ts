import { afterEach, describe, expect, it, vi } from "vitest";

import type { BootResult } from "../../src/engine/content/loader";

afterEach(() => {
  document.body.innerHTML = "";
  vi.resetModules();
});

async function mountPanel(props: {
  status: "booting" | "ready" | "error";
  boot: BootResult | null;
}) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { DevPanel } = await import("../../src/ui/debug/DevPanel");
  const React = await import("react");

  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);

  flushSync(() => {
    root.render(React.createElement(DevPanel, props));
  });
  return container;
}

describe("DevPanel", () => {
  it("renders the engine, ecs, and content version rows", async () => {
    const container = await mountPanel({
      status: "ready",
      boot: {
        ok: true,
        manifest: {
          contentVersion: "0.0.0",
          schemaVersions: { resource: 1, building: 1, profession: 1 },
          files: { resources: [], buildings: [], professions: [] },
        },
        bundle: {
          contentVersion: "0.0.0",
          resources: [],
          buildings: [],
          professions: [],
        },
      },
    });
    const text = container.textContent ?? "";
    expect(text).toContain("engine");
    expect(text).toContain("ecs-framework");
    expect(text).toContain("base@0.0.0");
    expect(text).toContain("ready");
  });

  it("surfaces the first error when boot fails", async () => {
    const container = await mountPanel({
      status: "error",
      boot: {
        ok: false,
        errors: [{ path: "manifest.json:contentVersion", message: "Required" }],
      },
    });
    const lastError = container.querySelector('[data-testid="dev-panel-last-error"]');
    expect(lastError?.textContent).toContain("manifest.json:contentVersion");
    expect(lastError?.textContent).toContain("Required");
  });

  it("renders placeholders for sim/worker rows that arrive in later phases", async () => {
    const container = await mountPanel({ status: "booting", boot: null });
    const text = container.textContent ?? "";
    expect(text).toContain("(phase 2)");
    expect(text).toContain("(phase 5)");
  });
});
