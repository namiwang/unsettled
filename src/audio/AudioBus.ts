export const AUDIO_CHANNELS = ["ambient", "sfx", "music", "ui"] as const;
export type AudioChannel = (typeof AUDIO_CHANNELS)[number];

export type AudioBusVolumes = Record<AudioChannel, number>;

export interface AudioBusSettings {
  readonly muted: boolean;
  readonly reducedMotion: boolean;
  readonly volumes: AudioBusVolumes;
}

export interface AudioPlayOptions {
  readonly loop?: boolean;
  readonly volume?: number;
  readonly fadeMs?: number;
  readonly crossFade?: boolean;
  readonly durationMs?: number;
}

export interface AudioBusOptions {
  readonly muted?: boolean;
  readonly reducedMotion?: boolean;
  readonly volumes?: Partial<Record<AudioChannel, number>>;
  readonly enableWebAudio?: boolean;
  readonly now?: () => number;
}

export interface AudioDebugEvent {
  readonly type: "play" | "stop" | "volume" | "mute" | "reduced-motion";
  readonly name: string | null;
  readonly channel: AudioChannel | null;
  readonly value: number | boolean | null;
  readonly atMs: number;
}

export interface ActiveSoundDebugInfo {
  readonly id: number;
  readonly name: string;
  readonly channel: AudioChannel;
  readonly loop: boolean;
  readonly state: "playing" | "fading-in" | "fading-out";
  readonly targetVolume: number;
  readonly fadeMs: number;
}

export interface AudioBusDebugState {
  readonly settings: AudioBusSettings;
  readonly effectiveVolumes: AudioBusVolumes;
  readonly active: readonly ActiveSoundDebugInfo[];
  readonly events: readonly AudioDebugEvent[];
}

interface ActiveSound {
  id: number;
  name: string;
  channel: AudioChannel;
  loop: boolean;
  state: "playing" | "fading-in" | "fading-out" | "stopped";
  targetVolume: number;
  fadeMs: number;
  source?: AudioScheduledSourceNode;
  gain?: GainNode;
  timeout?: ReturnType<typeof globalThis.setTimeout>;
}

type AudioContextConstructor = new () => AudioContext;

interface WindowWithWebKitAudio extends Window {
  readonly webkitAudioContext?: AudioContextConstructor;
}

const DEFAULT_VOLUMES: AudioBusVolumes = {
  ambient: 0.55,
  sfx: 0.8,
  music: 0.45,
  ui: 0.7,
};

const MAX_DEBUG_EVENTS = 200;

export class AudioBus {
  private readonly enableWebAudio: boolean;
  private readonly now: () => number;
  private context: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private readonly channelGains = new Map<AudioChannel, GainNode>();
  private readonly volumes: AudioBusVolumes;
  private readonly active: ActiveSound[] = [];
  private readonly events: AudioDebugEvent[] = [];
  private muted: boolean;
  private reducedMotion: boolean;
  private nextSoundId = 1;

  constructor(options: AudioBusOptions = {}) {
    this.enableWebAudio = options.enableWebAudio ?? true;
    this.now = options.now ?? defaultNow;
    this.muted = options.muted ?? false;
    this.reducedMotion = options.reducedMotion ?? false;
    this.volumes = {
      ambient: clampVolume(options.volumes?.ambient ?? DEFAULT_VOLUMES.ambient),
      sfx: clampVolume(options.volumes?.sfx ?? DEFAULT_VOLUMES.sfx),
      music: clampVolume(options.volumes?.music ?? DEFAULT_VOLUMES.music),
      ui: clampVolume(options.volumes?.ui ?? DEFAULT_VOLUMES.ui),
    };
  }

  play(name: string, channel: AudioChannel, options: AudioPlayOptions = {}): number {
    const loop = options.loop ?? (channel === "ambient" || channel === "music");
    const fadeMs = Math.max(0, Math.trunc(options.fadeMs ?? (loop ? 1_500 : 0)));
    const targetVolume = clampVolume(options.volume ?? 1);
    const existing = loop
      ? this.active.find(
          (sound) =>
            sound.name === name &&
            sound.channel === channel &&
            sound.loop === loop &&
            sound.state !== "fading-out" &&
            sound.state !== "stopped",
        )
      : undefined;
    if (existing) return existing.id;

    if (loop && (options.crossFade ?? (channel === "ambient" || channel === "music"))) {
      this.fadeOutChannelLoops(channel, name, fadeMs);
    }

    const sound: ActiveSound = {
      id: this.nextSoundId++,
      name,
      channel,
      loop,
      state: fadeMs > 0 ? "fading-in" : "playing",
      targetVolume,
      fadeMs,
    };

    this.attachWebAudioSource(sound, options.durationMs ?? 180);
    if (!loop && !sound.source) {
      sound.timeout = globalThis.setTimeout(
        () => this.stopActive(sound),
        Math.max(20, options.durationMs ?? 180),
      );
    }
    this.active.push(sound);
    this.record({ type: "play", name, channel, value: targetVolume });
    return sound.id;
  }

  stop(channel?: AudioChannel): void {
    for (const sound of [...this.active]) {
      if (channel && sound.channel !== channel) continue;
      this.stopActive(sound);
    }
    this.record({ type: "stop", name: null, channel: channel ?? null, value: null });
  }

  setVolume(channel: AudioChannel, value: number): void {
    this.volumes[channel] = clampVolume(value);
    this.updateChannelGains();
    this.record({ type: "volume", name: null, channel, value: this.volumes[channel] });
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.updateChannelGains();
    this.record({ type: "mute", name: null, channel: null, value: muted });
  }

  setReducedMotion(reducedMotion: boolean): void {
    this.reducedMotion = reducedMotion;
    this.updateChannelGains();
    this.record({
      type: "reduced-motion",
      name: null,
      channel: null,
      value: reducedMotion,
    });
  }

  getSettings(): AudioBusSettings {
    return {
      muted: this.muted,
      reducedMotion: this.reducedMotion,
      volumes: { ...this.volumes },
    };
  }

  getDebugState(): AudioBusDebugState {
    return {
      settings: this.getSettings(),
      effectiveVolumes: {
        ambient: this.effectiveChannelVolume("ambient"),
        sfx: this.effectiveChannelVolume("sfx"),
        music: this.effectiveChannelVolume("music"),
        ui: this.effectiveChannelVolume("ui"),
      },
      active: this.active
        .filter((sound): sound is ActiveSound & { state: "playing" | "fading-in" | "fading-out" } =>
          sound.state !== "stopped",
        )
        .map((sound) => ({
          id: sound.id,
          name: sound.name,
          channel: sound.channel,
          loop: sound.loop,
          state: sound.state,
          targetVolume: sound.targetVolume,
          fadeMs: sound.fadeMs,
        })),
      events: [...this.events],
    };
  }

  clearDebugEvents(): void {
    this.events.length = 0;
  }

  dispose(): void {
    this.stop();
    this.channelGains.clear();
    this.masterGain?.disconnect();
    this.masterGain = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
  }

  private fadeOutChannelLoops(channel: AudioChannel, exceptName: string, fadeMs: number): void {
    for (const sound of this.active) {
      if (!sound.loop || sound.channel !== channel || sound.name === exceptName) continue;
      if (sound.state === "stopped" || sound.state === "fading-out") continue;
      sound.state = "fading-out";
      sound.fadeMs = fadeMs;
      if (sound.gain && this.context) {
        const now = this.context.currentTime;
        sound.gain.gain.cancelScheduledValues(now);
        sound.gain.gain.setValueAtTime(sound.gain.gain.value, now);
        sound.gain.gain.linearRampToValueAtTime(0, now + fadeMs / 1000);
      }
      sound.timeout = globalThis.setTimeout(() => this.stopActive(sound), fadeMs);
    }
  }

  private attachWebAudioSource(sound: ActiveSound, durationMs: number): void {
    const context = this.ensureContext();
    if (!context) return;
    void context.resume().catch(() => undefined);
    const source = context.createOscillator();
    const gain = context.createGain();
    source.type = sound.channel === "music" ? "triangle" : "sine";
    source.frequency.value = frequencyForName(sound.name, sound.channel);
    gain.gain.value = sound.fadeMs > 0 ? 0 : sound.targetVolume;
    if (sound.fadeMs > 0) {
      gain.gain.linearRampToValueAtTime(sound.targetVolume, context.currentTime + sound.fadeMs / 1000);
      sound.timeout = globalThis.setTimeout(() => {
        if (sound.state === "fading-in") sound.state = "playing";
      }, sound.fadeMs);
    }
    source.connect(gain);
    const channelGain = this.channelGains.get(sound.channel);
    if (channelGain) gain.connect(channelGain);
    source.start();
    if (!sound.loop) {
      source.stop(context.currentTime + Math.max(0.02, durationMs / 1000));
      source.onended = () => this.stopActive(sound);
    }
    sound.source = source;
    sound.gain = gain;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enableWebAudio) return null;
    if (this.context) return this.context;
    const AudioContextClass = resolveAudioContextConstructor();
    if (!AudioContextClass) return null;
    try {
      const context = new AudioContextClass();
      const masterGain = context.createGain();
      masterGain.connect(context.destination);
      this.context = context;
      this.masterGain = masterGain;
      for (const channel of AUDIO_CHANNELS) {
        const gain = context.createGain();
        gain.connect(masterGain);
        this.channelGains.set(channel, gain);
      }
      this.updateChannelGains();
      return context;
    } catch {
      this.context = null;
      this.masterGain = null;
      this.channelGains.clear();
      return null;
    }
  }

  private updateChannelGains(): void {
    for (const channel of AUDIO_CHANNELS) {
      const gain = this.channelGains.get(channel);
      if (gain) gain.gain.value = this.effectiveChannelVolume(channel);
    }
  }

  private effectiveChannelVolume(channel: AudioChannel): number {
    if (this.muted) return 0;
    const reducedMultiplier =
      this.reducedMotion && (channel === "ambient" || channel === "music") ? 0.65 : 1;
    return clampVolume(this.volumes[channel] * reducedMultiplier);
  }

  private stopActive(sound: ActiveSound): void {
    if (sound.state === "stopped") return;
    sound.state = "stopped";
    if (sound.timeout) globalThis.clearTimeout(sound.timeout);
    try {
      sound.source?.stop();
    } catch {
      // Some browser sources throw if stop() is called after natural ending.
    }
    sound.source?.disconnect();
    sound.gain?.disconnect();
    const index = this.active.indexOf(sound);
    if (index >= 0) this.active.splice(index, 1);
  }

  private record(event: Omit<AudioDebugEvent, "atMs">): void {
    this.events.push({ ...event, atMs: this.now() });
    if (this.events.length > MAX_DEBUG_EVENTS) this.events.shift();
  }
}

function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function defaultNow(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return 0;
}

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  return window.AudioContext ?? (window as WindowWithWebKitAudio).webkitAudioContext ?? null;
}

function frequencyForName(name: string, channel: AudioChannel): number {
  let hash = channel.charCodeAt(0) * 97;
  for (let index = 0; index < name.length; index += 1) {
    hash = (Math.imul(hash, 31) + name.charCodeAt(index)) >>> 0;
  }
  const base = channel === "music" ? 110 : channel === "ambient" ? 82 : 220;
  return base + (hash % 19) * (channel === "music" ? 8 : 17);
}
