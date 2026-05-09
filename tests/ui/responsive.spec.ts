import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const cssPath = join(process.cwd(), "src/styles/breakpoints.css");

describe("responsive reach CSS", () => {
  it("declares phone, tablet, and desktop-oriented breakpoints", () => {
    const css = readFileSync(cssPath, "utf8");
    expect(css).toContain("@media (max-width: 767px)");
    expect(css).toContain("@media (min-width: 768px) and (max-width: 1024px)");
    expect(css).toContain("@media (max-width: 1024px)");
  });

  it("keeps touch targets at least 44px and collapses right rail panels", () => {
    const css = readFileSync(cssPath, "utf8");
    expect(css).toMatch(/min-height:\s*44px/u);
    expect(css).toMatch(/min-width:\s*44px/u);
    expect(css).toContain(".building-inspector");
    expect(css).toContain("bottom: 12px");
    expect(css).toContain("max-height: 42vh");
  });

  it("caps panel heights for 800x600-style short viewports", () => {
    const css = readFileSync(cssPath, "utf8");
    expect(css).toContain("@media (max-height: 600px)");
    expect(css).toContain("max-height: 120px");
  });
});
