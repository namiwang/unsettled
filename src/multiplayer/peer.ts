export type PeerMessage =
  | { readonly type: "hello"; readonly viewerId: string }
  | { readonly type: "snapshot"; readonly tick: number; readonly bytes: Uint8Array }
  | { readonly type: "disconnect"; readonly reason: string; readonly peerId?: string };

export interface PeerEndpoint {
  readonly id: string;
  readonly multiplexed?: boolean;
  send(message: PeerMessage): void;
  onMessage(listener: (message: PeerMessage) => void): () => void;
  close(reason?: string): void;
}

export interface PeerPair {
  readonly host: PeerEndpoint;
  readonly viewer: PeerEndpoint;
}

const LOCAL_CHANNELS = new Map<string, Set<LocalPeerEndpoint>>();

export function createInMemoryPeerPair(hostId = "host", viewerId = "viewer"): PeerPair {
  const hostListeners = new Set<(message: PeerMessage) => void>();
  const viewerListeners = new Set<(message: PeerMessage) => void>();
  let closed = false;
  const host: PeerEndpoint = {
    id: hostId,
    send(message): void {
      if (closed) return;
      for (const listener of viewerListeners) listener(message);
    },
    onMessage(listener): () => void {
      hostListeners.add(listener);
      return () => hostListeners.delete(listener);
    },
    close(reason = "closed"): void {
      if (closed) return;
      closed = true;
      for (const listener of viewerListeners) listener({ type: "disconnect", reason, peerId: hostId });
    },
  };
  const viewer: PeerEndpoint = {
    id: viewerId,
    send(message): void {
      if (closed) return;
      for (const listener of hostListeners) listener(message);
    },
    onMessage(listener): () => void {
      viewerListeners.add(listener);
      return () => viewerListeners.delete(listener);
    },
    close(reason = "closed"): void {
      if (closed) return;
      closed = true;
      for (const listener of hostListeners)
        listener({ type: "disconnect", reason, peerId: viewerId });
    },
  };
  return { host, viewer };
}

export function createSpectatePeerEndpoint(sessionId: string, endpointId: string): PeerEndpoint {
  const channelName = `unsettled.spectate.${sessionId}`;
  const BroadcastChannelCtor =
    typeof window !== "undefined" ? window.BroadcastChannel : undefined;
  if (typeof BroadcastChannelCtor === "function") {
    return createBroadcastPeerEndpoint(channelName, endpointId, BroadcastChannelCtor);
  }
  return createLocalPeerEndpoint(channelName, endpointId);
}

interface BroadcastWireMessage {
  readonly senderId: string;
  readonly message: PeerMessage;
}

function createBroadcastPeerEndpoint(
  channelName: string,
  endpointId: string,
  BroadcastChannelCtor: typeof BroadcastChannel,
): PeerEndpoint {
  const listeners = new Set<(message: PeerMessage) => void>();
  const channel = new BroadcastChannelCtor(channelName);
  let closed = false;
  const onMessage = (event: MessageEvent<BroadcastWireMessage>) => {
    const wire = event.data;
    if (!wire || wire.senderId === endpointId) return;
    for (const listener of listeners) listener(clonePeerMessage(wire.message));
  };
  channel.addEventListener("message", onMessage);
  const send = (message: PeerMessage) => {
    if (closed) return;
    channel.postMessage({ senderId: endpointId, message: clonePeerMessage(message) });
  };
  return {
    id: endpointId,
    multiplexed: true,
    send(message): void {
      send(message);
    },
    onMessage(listener): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    close(reason = "closed"): void {
      if (closed) return;
      send({ type: "disconnect", reason, peerId: endpointId });
      closed = true;
      listeners.clear();
      channel.removeEventListener("message", onMessage);
      channel.close();
    },
  };
}

function createLocalPeerEndpoint(channelName: string, endpointId: string): PeerEndpoint {
  let channel = LOCAL_CHANNELS.get(channelName);
  if (!channel) {
    channel = new Set();
    LOCAL_CHANNELS.set(channelName, channel);
  }
  const endpoint = new LocalPeerEndpoint(channelName, endpointId);
  channel.add(endpoint);
  return endpoint;
}

class LocalPeerEndpoint implements PeerEndpoint {
  readonly multiplexed = true;
  private readonly listeners = new Set<(message: PeerMessage) => void>();
  private closed = false;

  constructor(
    private readonly channelName: string,
    readonly id: string,
  ) {}

  send(message: PeerMessage): void {
    if (this.closed) return;
    const peers = LOCAL_CHANNELS.get(this.channelName);
    if (!peers) return;
    for (const peer of peers) {
      if (peer === this) continue;
      peer.emit(clonePeerMessage(message));
    }
  }

  onMessage(listener: (message: PeerMessage) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  close(reason = "closed"): void {
    if (this.closed) return;
    this.send({ type: "disconnect", reason, peerId: this.id });
    this.closed = true;
    this.listeners.clear();
    const peers = LOCAL_CHANNELS.get(this.channelName);
    peers?.delete(this);
    if (peers?.size === 0) LOCAL_CHANNELS.delete(this.channelName);
  }

  private emit(message: PeerMessage): void {
    if (this.closed) return;
    for (const listener of this.listeners) listener(message);
  }
}

function clonePeerMessage(message: PeerMessage): PeerMessage {
  if (message.type !== "snapshot") return { ...message };
  return { ...message, bytes: new Uint8Array(message.bytes) };
}
