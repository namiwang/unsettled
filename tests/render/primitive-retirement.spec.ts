import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

describe("primitive renderer retirement", () => {
  it("removes the primitive renderer directory and the retired renderer flag from source", () => {
    const root = process.cwd();
    expect(existsSync(join(root, "src", "render", "primitives"))).toBe(false);

    const sourceFiles = listSourceFiles(join(root, "src"));
    const retiredFlag = "use" + "Three";
    const offenders = sourceFiles.filter((file) => readFileSync(file, "utf8").includes(retiredFlag));
    expect(offenders).toEqual([]);
  });
});

function listSourceFiles(root: string): string[] {
  const entries = readdirSync(root);
  const files: string[] = [];
  for (const entry of entries) {
    const path = join(root, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      files.push(...listSourceFiles(path));
    } else if (/\.[cm]?tsx?$/.test(entry)) {
      files.push(path);
    }
  }
  return files;
}
