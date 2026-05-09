import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createSim } from "../../src/engine/ecs";
import type { SessionRecorder } from "../../src/engine/session/recorder";
import type { SimRuntime } from "../../src/runtime/sim";
import {
  createPostcardPlaySnapshot,
  parsePostcardPayload,
  PostcardView,
  SharePostcard,
} from "../../src/ui/SharePostcard";
import {
  createPostcardWorker,
  POSTCARD_MAX_BYTES,
  POSTCARD_TTL_MS,
} from "../../worker/postcard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
});

describe("postcard worker", () => {
  it("uploads and retrieves an opt-in postcard with TTL", async () => {
    let now = 1_000;
    const worker = createPostcardWorker({
      now: () => now,
      idGenerator: () => "card-1",
    });
    const payload = postcardPayload();
    const upload = await worker.fetch(
      new Request("https://example.test/postcards", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    );
    expect(upload.status).toBe(201);
    const retrieve = await worker.fetch(new Request("https://example.test/postcards/card-1"));
    expect(retrieve.status).toBe(200);
    expect((await retrieve.json()) as unknown).toMatchObject(payload);

    now += POSTCARD_TTL_MS + 1;
    const expired = await worker.fetch(new Request("https://example.test/postcards/card-1"));
    expect(expired.status).toBe(410);
  });

  it("enforces size caps and rate limits", async () => {
    const worker = createPostcardWorker({ now: () => 1_000, idGenerator: () => "card" });
    const tooLarge = "x".repeat(POSTCARD_MAX_BYTES + 1);
    const large = await worker.fetch(
      new Request("https://example.test/postcards", { method: "POST", body: tooLarge }),
    );
    expect(large.status).toBe(413);

    let lastStatus = 0;
    for (let index = 0; index < 21; index += 1) {
      const response = await worker.fetch(
        new Request("https://example.test/postcards", {
          method: "POST",
          headers: { "cf-connecting-ip": "203.0.113.9" },
          body: JSON.stringify(postcardPayload(index)),
        }),
      );
      lastStatus = response.status;
    }
    expect(lastStatus).toBe(429);
  });
});

describe("SharePostcard UI", () => {
  it("renders a postcard and uploads only after explicit opt-in click", async () => {
    const fetcher = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) =>
      Promise.resolve(new Response(JSON.stringify({ url: "/postcards/card-2" }), { status: 201 })),
    );
    const container = await mountSharePostcard(fetcher as unknown as typeof fetch);
    expect(fetcher).not.toHaveBeenCalled();

    await act(async () => {
      container.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const request = fetcher.mock.calls[0]?.[1];
    const uploaded = JSON.parse(String(request?.body)) as ReturnType<typeof postcardPayload>;
    expect(uploaded.screenshotDataUrl).toBe("data:image/png;base64,app-rendered");
    expect(uploaded.snapshot).toContain('"version":1');
    expect(uploaded.playFromHere.filename).toMatch(/\.session$/u);

    const view = await mountPostcardView();
    expect(view.textContent).toContain("Year");
    expect(view.querySelector("img")?.getAttribute("src")).toContain("data:image/svg+xml");
  });

  it("imports play-from-here from stored session contents instead of the display link", () => {
    const payload = parsePostcardPayload({
      ...postcardPayload(31),
      sessionLink: "#session=v1.inert-display-link",
      playFromHere: sessionPlayFromHere(31),
      snapshot: sessionPlayFromHere(31).contents,
    });

    const snapshot = createPostcardPlaySnapshot(payload.playFromHere, {
      autonomousJobs: false,
    });

    expect(snapshot.state.tick).toBe(2);
    expect(snapshot.state.runtime.stockpiles).toHaveLength(1);
  });
});

async function mountSharePostcard(fetcher: typeof fetch): Promise<HTMLElement> {
  const { createRoot } = await import("react-dom/client");
  const React = await import("react");
  const sim = createSim({ seed: 22n, autonomousJobs: false });
  const snapshot = sim.takeSnapshot();
  const runtime = {
    requestSnapshot: () => Promise.resolve(snapshot),
    sim: {
      getCalendar: () => ({ year: 1 }),
      getCitizens: () => [],
      getBuildings: () => [],
    },
  } as unknown as SimRuntime;
  const recorder = {
    snapshot: () => ({
      version: 1,
      seed: "22",
      contentVersion: "base@test",
      startedTick: 0,
      finalTick: snapshot.state.tick,
      inputs: [],
    }),
  } as unknown as SessionRecorder;
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(
      React.createElement(SharePostcard, {
        runtime,
        sessionRecorder: recorder,
        fetcher,
        captureScreenshot: () => "data:image/png;base64,app-rendered",
      }),
    );
  });
  sim.dispose();
  return container;
}

async function mountPostcardView(): Promise<HTMLElement> {
  const { createRoot } = await import("react-dom/client");
  const React = await import("react");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    root.render(
      React.createElement(PostcardView, {
        screenshotDataUrl: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
        stats: { year: 5, citizens: 47, buildings: 12 },
        sessionLink: "#session=v1.demo",
      }),
    );
  });
  return container;
}

function postcardPayload(index = 0) {
  return {
    screenshotDataUrl: "data:image/svg+xml,%3Csvg%3E%3C/svg%3E",
    stats: { year: 5, citizens: 47 + index, buildings: 12 },
    sessionLink: "#session=v1.demo",
    snapshot: `{"version":1,"seed":"${index}","contentVersion":"base@test","startedTick":0,"finalTick":0,"inputs":[]}`,
    playFromHere: {
      kind: "session" as const,
      filename: `card-${index}.session`,
      mimeType: "application/vnd.unsettled.session+json",
      contents: `{"version":1,"seed":"${index}","contentVersion":"base@test","startedTick":0,"finalTick":0,"inputs":[]}`,
    },
  };
}

function sessionPlayFromHere(seed: number) {
  const contents = JSON.stringify({
    version: 1,
    seed: String(seed),
    contentVersion: "base@test",
    startedTick: 0,
    finalTick: 2,
    inputs: [
      {
        assignedTick: 1,
        order: 0,
        input: { kind: "createStockpile", zone: { x: 6, y: 6, w: 2, h: 2 } },
      },
    ],
  });
  return {
    kind: "session" as const,
    filename: `card-${seed}.session`,
    mimeType: "application/vnd.unsettled.session+json",
    contents,
  };
}
