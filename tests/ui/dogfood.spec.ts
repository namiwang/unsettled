import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BETA_OPT_IN_STORAGE_KEY, readBetaOptIn } from "../../src/ui/BetaInvite";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Array<{ unmount(): void }> = [];

afterEach(() => {
  act(() => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  document.body.innerHTML = "";
  localStorage.clear();
  vi.resetModules();
});

describe("soft-launch dogfood UI", () => {
  it("stores explicit beta opt-in choices", async () => {
    const onChoice = vi.fn();
    const container = await mountBetaInvite(onChoice);
    const optIn = buttonByText(container, "Opt in");

    await act(async () => {
      optIn.click();
      await settle();
    });

    expect(localStorage.getItem(BETA_OPT_IN_STORAGE_KEY)).toBe("1");
    expect(readBetaOptIn()).toBe(true);
    expect(onChoice).toHaveBeenCalledWith(true);
    expect(container.textContent).not.toContain("Closed playtest opt-in");
  });

  it("keeps feedback disabled when no endpoint is configured", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const container = await mountFeedbackForm({ endpoint: "", fetchImpl });

    await act(async () => {
      buttonByText(container, "Send feedback").click();
      await settle();
    });
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      setText(textarea, "Found a rendering issue.");
      buttonByText(container, "Send").click();
      await settle();
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Feedback endpoint is not configured");
  });

  it("sends feedback only to the configured endpoint", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const container = await mountFeedbackForm({ endpoint: "/feedback", fetchImpl });

    await act(async () => {
      buttonByText(container, "Send feedback").click();
      await settle();
    });
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    await act(async () => {
      setText(textarea, "The dogfood build feels stable.");
      buttonByText(container, "Send").click();
      await settle();
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "/feedback",
      expect.objectContaining({
        body: expect.stringContaining("The dogfood build feels stable."),
        method: "POST",
      }),
    );
    expect(container.textContent).toContain("Thanks");
  });
});

async function mountBetaInvite(onChoice: (enabled: boolean) => void) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const React = await import("react");
  const { BetaInvite } = await import("../../src/ui/BetaInvite");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    flushSync(() => {
      root.render(React.createElement(BetaInvite, { onChoice }));
    });
  });
  return container;
}

async function mountFeedbackForm(props: {
  readonly endpoint: string;
  readonly fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}) {
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const React = await import("react");
  const { FeedbackForm } = await import("../../src/ui/FeedbackForm");
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  await act(async () => {
    flushSync(() => {
      root.render(React.createElement(FeedbackForm, props));
    });
  });
  return container;
}

function buttonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find(
    (candidate) => candidate.textContent === text,
  );
  if (!(button instanceof HTMLButtonElement)) throw new Error(`button not found: ${text}`);
  return button;
}

function setText(textarea: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
  setter?.call(textarea, value);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.dispatchEvent(new Event("change", { bubbles: true }));
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
