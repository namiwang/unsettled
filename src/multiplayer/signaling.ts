export interface SpectateInvite {
  readonly sessionId: string;
  readonly url: string;
}

export function createSpectateInvite(origin: string, sessionId: string): SpectateInvite {
  const safeSessionId = encodeURIComponent(sessionId);
  const base = origin.endsWith("/") ? origin.slice(0, -1) : origin;
  return {
    sessionId,
    url: `${base}/#spectate=${safeSessionId}`,
  };
}

export function parseSpectateInvite(hash: string): string | null {
  const normalized = hash.startsWith("#") ? hash.slice(1) : hash;
  const params = new URLSearchParams(normalized);
  const value = params.get("spectate");
  return value && value.length > 0 ? value : null;
}
