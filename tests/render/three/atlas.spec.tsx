import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import {
  ICON_ATLAS,
  ICON_ATLAS_BYTE_LIMIT,
  ICON_ATLAS_MANIFEST,
  ICON_NAMES,
} from "../../../src/render/three/atlas/manifest";
import { Icon } from "../../../src/ui/shell/Icon";

const roots: Root[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  document.body.innerHTML = "";
});

describe("UI icon atlas", () => {
  it("packs the typed manifest into one inline atlas below 512 KB", () => {
    expect(ICON_ATLAS.byteLength).toBeLessThan(ICON_ATLAS_BYTE_LIMIT);
    expect(Object.keys(ICON_ATLAS_MANIFEST).sort()).toEqual([...ICON_NAMES].sort());
    expect(ICON_ATLAS.dataUri.startsWith("data:image/svg+xml,")).toBe(true);
  });

  it("renders React icons from the atlas manifest", () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    roots.push(root);
    flushSync(() => root.render(createElement(Icon, { name: "save", label: "Save" })));

    const icon = container.querySelector("[data-icon='save']") as HTMLElement | null;
    expect(icon).not.toBeNull();
    expect(icon?.getAttribute("role")).toBe("img");
    expect(icon?.getAttribute("aria-label")).toBe("Save");
    expect(icon?.getAttribute("data-atlas")).toBe("ui-icons");
    expect(icon?.getAttribute("style")).toContain("background-size");
  });
});
