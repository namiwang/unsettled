import { describe, expect, it, vi } from "vitest";

import { createErrorOnlyLogger, createErrorOnlyReport } from "../../src/telemetry/error-only";

describe("error-only telemetry", () => {
  it("is disabled unless explicitly configured", async () => {
    const logger = createErrorOnlyLogger({ enabled: true });

    await expect(logger.report(new Error("boom"))).resolves.toBe(false);
    expect(logger.enabled).toBe(false);
  });

  it("posts only error fields and strips query strings from stacks", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
      return new Response(null, { status: 204 });
    });
    const error = new Error("boom");
    error.stack = "Error: boom\nat load (app.js?token=secret&save=payload:1:2)";

    const logger = createErrorOnlyLogger({
      enabled: true,
      endpoint: "/playtest/errors",
      fetchImpl,
      userAgent: "test-browser",
      version: "0.23.10",
    });

    await expect(logger.report(error, "manual")).resolves.toBe(true);

    const firstCall = fetchImpl.mock.calls[0] as
      | [RequestInfo | URL, RequestInit | undefined]
      | undefined;
    expect(firstCall).toBeDefined();
    if (!firstCall) return;
    const init = firstCall[1] ?? {};
    const payload = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(Object.keys(payload).sort()).toEqual(["browser", "message", "source", "stack", "version"]);
    expect(payload).toMatchObject({
      browser: "test-browser",
      message: "boom",
      source: "manual",
      version: "0.23.10",
    });
    expect(String(payload.stack)).not.toContain("token=secret");
    expect(String(payload.stack)).not.toContain("save=payload");
    expect(String(init.body)).not.toContain("serialized colony");
  });

  it("normalizes non-Error values without adding save payloads", () => {
    expect(
      createErrorOnlyReport("plain failure", {
        browser: "browser",
        source: "error",
        version: "v",
      }),
    ).toEqual({
      browser: "browser",
      message: "plain failure",
      source: "error",
      stack: null,
      version: "v",
    });
  });
});
