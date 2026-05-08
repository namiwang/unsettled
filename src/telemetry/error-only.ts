export interface ErrorOnlyReport {
  readonly message: string;
  readonly stack: string | null;
  readonly version: string;
  readonly browser: string;
  readonly source: "error" | "unhandledrejection" | "manual";
}

export interface ErrorOnlyLoggerOptions {
  readonly endpoint?: string;
  readonly enabled?: boolean;
  readonly version?: string;
  readonly fetchImpl?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  readonly userAgent?: string;
}

export interface InstalledErrorOnlyLogger {
  readonly enabled: boolean;
  report(error: unknown, source?: ErrorOnlyReport["source"]): Promise<boolean>;
  dispose(): void;
}

export function createErrorOnlyLogger(
  options: ErrorOnlyLoggerOptions = {},
): InstalledErrorOnlyLogger {
  const endpoint = options.endpoint?.trim() ?? "";
  const fetchImpl = options.fetchImpl ?? globalThis.fetch?.bind(globalThis);
  const enabled = Boolean(options.enabled && endpoint && fetchImpl);
  const version = options.version ?? currentVersion();
  const browser = options.userAgent ?? readUserAgent();

  async function report(
    error: unknown,
    source: ErrorOnlyReport["source"] = "manual",
  ): Promise<boolean> {
    if (!enabled || !fetchImpl) return false;
    const payload = createErrorOnlyReport(error, { version, browser, source });
    await fetchImpl(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    });
    return true;
  }

  return {
    enabled,
    report,
    dispose() {
      // No resources are retained by the standalone reporter.
    },
  };
}

export function installWindowErrorLogger(
  options: ErrorOnlyLoggerOptions = {},
): InstalledErrorOnlyLogger {
  const logger = createErrorOnlyLogger(options);
  if (!logger.enabled || typeof window === "undefined") return logger;

  const onError = (event: ErrorEvent) => {
    void logger.report(event.error ?? event.message, "error").catch(() => undefined);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    void logger.report(event.reason, "unhandledrejection").catch(() => undefined);
  };
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  return {
    ...logger,
    dispose() {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      logger.dispose();
    },
  };
}

export function createErrorOnlyReport(
  error: unknown,
  options: {
    readonly version: string;
    readonly browser: string;
    readonly source: ErrorOnlyReport["source"];
  },
): ErrorOnlyReport {
  const normalized = normalizeError(error);
  return {
    message: normalized.message,
    stack: normalized.stack,
    version: options.version,
    browser: options.browser,
    source: options.source,
  };
}

function normalizeError(error: unknown): { readonly message: string; readonly stack: string | null } {
  if (error instanceof Error) {
    return {
      message: error.message,
      stack: sanitizeStack(error.stack ?? null),
    };
  }
  return { message: String(error), stack: null };
}

function sanitizeStack(stack: string | null): string | null {
  if (!stack) return null;
  return stack
    .split("\n")
    .slice(0, 12)
    .map((line) => line.replace(/\?.*$/u, ""))
    .join("\n");
}

function currentVersion(): string {
  return typeof __ENGINE_VERSION__ !== "undefined" ? __ENGINE_VERSION__ : "unknown";
}

function readUserAgent(): string {
  if (typeof navigator === "undefined") return "unknown";
  return navigator.userAgent;
}
