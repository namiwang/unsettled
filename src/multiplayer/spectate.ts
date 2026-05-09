import { loadSnapshot, type SnapshotState } from "../engine/snapshot";
import type { SimRuntime } from "../runtime/sim";
import type { PeerEndpoint, PeerMessage } from "./peer";

export interface SpectateHost {
  readonly viewerCount: () => number;
  readonly latestTick: () => number;
  readonly connect: (peer: PeerEndpoint) => () => void;
  readonly dispose: () => void;
}

export interface SpectateViewer {
  readonly readonly: true;
  readonly connected: () => boolean;
  readonly latestSnapshot: () => SnapshotState | null;
  readonly disconnectReason: () => string | null;
  readonly dispose: () => void;
}

export interface SpectateViewerOptions {
  readonly onSnapshot?: (snapshot: SnapshotState) => void;
  readonly onDisconnect?: (reason: string | null) => void;
  readonly onReconnect?: () => void;
}

export interface SpectateHostOptions {
  readonly runtime: SimRuntime;
  readonly everyTicks?: number;
}

const DEFAULT_SNAPSHOT_INTERVAL_TICKS = 16;

export function createSpectateHost(options: SpectateHostOptions): SpectateHost {
  const peers = new Map<string, PeerEndpoint>();
  const viewerIds = new Set<string>();
  const everyTicks = options.everyTicks ?? DEFAULT_SNAPSHOT_INTERVAL_TICKS;
  let latestBytes: Uint8Array | null = null;
  let latestTick = options.runtime.getTick();
  let disposed = false;

  const unsubscribe = options.runtime.onStats((stats) => {
    if (disposed || stats.tick === 0 || stats.tick % everyTicks !== 0) return;
    void streamLatestSnapshot(stats.tick);
  });

  const streamLatestSnapshot = async (tick: number) => {
    if (disposed) return;
    const snapshot = await options.runtime.requestSnapshot();
    if (disposed) return;
    latestBytes = snapshot.bytes;
    latestTick = tick;
    const message: PeerMessage = { type: "snapshot", tick: snapshot.state.tick, bytes: snapshot.bytes };
    for (const peer of peers.values()) peer.send(message);
  };

  const connect = (peer: PeerEndpoint): (() => void) => {
    peers.set(peer.id, peer);
    const off = peer.onMessage((message) => {
      if (message.type === "hello" && latestBytes) {
        if (peer.multiplexed) viewerIds.add(message.viewerId);
        peer.send({ type: "snapshot", tick: latestTick, bytes: latestBytes });
      }
      if (message.type === "hello" && !latestBytes) {
        if (peer.multiplexed) viewerIds.add(message.viewerId);
        void streamLatestSnapshot(options.runtime.getTick());
      }
      if (message.type === "disconnect") {
        if (peer.multiplexed && message.peerId && message.peerId !== peer.id) {
          viewerIds.delete(message.peerId);
          return;
        }
        peers.delete(peer.id);
      }
    });
    if (latestBytes) peer.send({ type: "snapshot", tick: latestTick, bytes: latestBytes });
    else void streamLatestSnapshot(options.runtime.getTick());
    return () => {
      off();
      peers.delete(peer.id);
    };
  };

  return {
    viewerCount: () =>
      [...peers.values()].filter((peer) => !peer.multiplexed).length + viewerIds.size,
    latestTick: () => latestTick,
    connect,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      for (const peer of peers.values()) peer.send({ type: "disconnect", reason: "host closed" });
      peers.clear();
      viewerIds.clear();
    },
  };
}

export function createSpectateViewer(
  peer: PeerEndpoint,
  options: SpectateViewerOptions = {},
): SpectateViewer {
  let connected = true;
  let latestSnapshot: SnapshotState | null = null;
  let disconnectReason: string | null = null;
  const off = peer.onMessage((message) => {
    if (message.type === "snapshot") {
      latestSnapshot = loadSnapshot(message.bytes);
      connected = true;
      disconnectReason = null;
      options.onReconnect?.();
      options.onSnapshot?.(latestSnapshot);
      return;
    }
    if (message.type === "disconnect") {
      connected = false;
      disconnectReason = message.reason;
      options.onDisconnect?.(disconnectReason);
    }
  });
  peer.send({ type: "hello", viewerId: peer.id });
  return {
    readonly: true,
    connected: () => connected,
    latestSnapshot: () => latestSnapshot,
    disconnectReason: () => disconnectReason,
    dispose(): void {
      connected = false;
      off();
      peer.close("viewer closed");
    },
  };
}
