import { createRequire } from "node:module";

import type * as current from "@playwright/test";

const requirePlaywright = createRequire(import.meta.url);
const selected = requirePlaywright(
  process.env.UNSETTLED_PLAYWRIGHT_BUNDLE === "previous"
    ? "playwright-test-previous"
    : "@playwright/test",
) as typeof current;

export const test = selected.test as typeof current.test;
export const expect = selected.expect as typeof current.expect;
export const defineConfig = selected.defineConfig as typeof current.defineConfig;
export const devices = selected.devices as typeof current.devices;
