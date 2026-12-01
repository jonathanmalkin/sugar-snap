import type { PraiseWord, SpecialType } from '../engine/types';
import { getMusicTrackMeta, type ISoundEngine, type MusicTrackId, type SoundSettings } from './soundTypes';

/**
 * Sugar Snap procedural Web Audio studio.
 *
 * Everything is synthesized on the fly: no audio files. All SFX and music run
 * through their own gain buses into a gentle master compressor so huge
 * cascades stay rich and punchy without clipping.
 */

type WaveType = OscillatorType;

interface ToneOpts {
  freq: number;
  /** Optional pitch glide target, reached at `t + (glide ?? dur)`. */
  freqEnd?: number;
  glide?: number;
  t: number;
  dur: number;
  gain: number;
  type?: WaveType;
  attack?: number;
  detune?: number;
  dest?: AudioNode;
  /** Optional per-voice lowpass. */
  lowpass?: number;
}

interface NoiseOpts {
  t: number;
  dur: number;
  gain: number;
  filter: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  dest?: AudioNode;
}

const DEFAULT_SETTINGS: SoundSettings = {
  sfxEnabled: true,
  musicEnabled: true,
  sfxVolume: 0.8,
  musicVolume: 0.5,
};

const RAMP = 0.15; // 150ms gain ramps: toggles never click
const SILENT = 0.0001;

/** MIDI note number -> Hz. */
const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** Signature ascending cascade: C5 D5 E5 G5 A5 C6 D6 E6 G6 A6 C7. */
const CASCADE_MIDI = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96] as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const clamp01 = (v: number): number => clamp(Number.isFinite(v) ? v : 0, 0, 1);

const TRACK_FADE_SEC = 0.22;
const LOOP_CROSSFADE_SEC = 2.0;
const SILENCE_RMS = 0.008; // ~-42 dB: trims dead silence without cutting quiet notes
const MAX_EDGE_TRIM_SEC = 3.5;
const WATCHDOG_INTERVAL_MS = 5000;
const MAX_LOAD_RETRIES = 3;

export interface TrackLoopMeta {
  loopStart: number;
  loopEnd: number;
  needsCrossfade: boolean;
  crossfadeSec: number;
}

/**
 * Inspects decoded PCM samples once per track to:
 * 1) trim leading/trailing dead silence (e.g. MP3 encoder padding or silent intros), and
 * 2) detect tracks that fade out at the end so we overlap-crossfade the loop seam
 *    while leaving beat-matched native loops untouched.
 */
export function analyzeLoopMetadata(buf: AudioBuffer): TrackLoopMeta {
  const duration = Number.isFinite(buf.duration) ? Math.max(0, buf.duration) : 0;
  const fallback: TrackLoopMeta = {
    loopStart: 0,
    loopEnd: duration,
    needsCrossfade: false,
    crossfadeSec: 0,
  };
  if (
    duration <= 0 ||
    typeof buf.getChannelData !== 'function' ||
    !Number.isFinite(buf.sampleRate) ||
    buf.sampleRate <= 0 ||
    !Number.isFinite(buf.length) ||
    buf.length <= 0 ||
    buf.numberOfChannels <= 0
  ) {
    return fallback;
  }

  const sr = buf.sampleRate;
  const len = buf.length;
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
  if (!ch0 || ch0.length === 0) return fallback;

  const frameSamples = Math.max(1, Math.floor(sr * 0.05)); // 50ms windows
  const stride = 4;
  const frameRms = (start: number, end: number): number => {
    const s = Math.max(0, Math.floor(start));
    const e = Math.min(len, Math.floor(end));
    if (e <= s) return 0;
    let sumSq = 0;
    let n = 0;
    for (let i = s; i < e; i += stride) {
      const a = ch0[i] ?? 0;
      sumSq += a * a;
      n += 1;
      if (ch1) {
        const b = ch1[i] ?? 0;
        sumSq += b * b;
        n += 1;
      }
    }
    return n > 0 ? Math.sqrt(sumSq / n) : 0;
  };

  const maxTrimSamples = Math.min(Math.floor(sr * MAX_EDGE_TRIM_SEC), Math.floor(len * 0.2));

  // Leading silence scan
  let startSample = 0;
  for (let pos = 0; pos < maxTrimSamples; pos += frameSamples) {
    if (frameRms(pos, pos + frameSamples) >= SILENCE_RMS) {
      startSample = Math.max(0, pos - frameSamples);
      break;
    }
    startSample = pos + frameSamples;
  }
  if (startSample >= maxTrimSamples && frameRms(maxTrimSamples, maxTrimSamples + frameSamples) < SILENCE_RMS) {
    startSample = 0;
  }

  // Trailing silence scan
  let endSample = len;
  const tailScanFloor = Math.max(startSample, len - maxTrimSamples);
  for (let pos = len; pos > tailScanFloor; pos -= frameSamples) {
    if (frameRms(pos - frameSamples, pos) >= SILENCE_RMS) {
      endSample = Math.min(len, pos + frameSamples);
      break;
    }
    endSample = pos - frameSamples;
  }
  if (endSample <= tailScanFloor && frameRms(tailScanFloor - frameSamples, tailScanFloor) < SILENCE_RMS) {
    endSample = len;
  }

  let loopStart = startSample / sr;
  let loopEnd = endSample / sr;
  const minPlayable = Math.min(4, duration);
  if (loopEnd - loopStart < minPlayable) {
    loopStart = 0;
    loopEnd = duration;
  }

  const loopDur = loopEnd - loopStart;
  let needsCrossfade = false;
  let crossfadeSec = 0;
  if (loopDur >= 12) {
    const midStart = Math.floor((loopStart + loopDur * 0.45) * sr);
    const midRms = frameRms(midStart, midStart + Math.floor(sr * 2.0));
    const tailEnd = Math.floor(loopEnd * sr);
    const tailRms = frameRms(tailEnd - Math.floor(sr * 1.5), tailEnd);
    // >= 5 dB drop in the last 1.5s indicates an authored fade-out rather than a beat-matched loop.
    if (midRms > 0.01 && tailRms < midRms * 0.56) {
      needsCrossfade = true;
      crossfadeSec = Math.min(LOOP_CROSSFADE_SEC, loopDur * 0.15);
    }
  }

  return { loopStart, loopEnd, needsCrossfade, crossfadeSec };
}

function audioTrackUrl(track: MusicTrackId): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}audio/${getMusicTrackMeta(track).file}`;
}

export class SoundEngine implements ISoundEngine {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private settings: SoundSettings = { ...DEFAULT_SETTINGS };
  private unlocked = false;
  private disposed = false;
  private suspendPending: Promise<void> | null = null;
  private resumePending: Promise<void> | null = null;
  private lastCtxState: string | null = null;
  private wasInterrupted = false;
  private lastSfxGain: number | null = null;
  private lastMusicGain: number | null = null;

  private musicWanted = false;
  private currentTrack: MusicTrackId = 'bossa';
  private activeSource: AudioBufferSourceNode | null = null;
  private activeTrackGain: GainNode | null = null;
  private activeTrackId: MusicTrackId | null = null;
  private activeTrackStartedAt = 0;
  private loadingTrackId: MusicTrackId | null = null;
  private trackBuffers = new Map<MusicTrackId, AudioBuffer>();
  private trackLoopMeta = new Map<MusicTrackId, TrackLoopMeta>();
  private trackLoads = new Map<MusicTrackId, Promise<AudioBuffer | null>>();
  private musicToken = 0;
  private loadRetryCount = 0;
  private consecutiveEndRestarts = 0;
  private crossfadeTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;

  private lastPlayed = new Map<string, number>();
  private seekerStep = 0;
  private lastSeekerAt = -1;

  private readonly onVisibility = (): void => {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      if (ctx.state === 'running') {
        const pending = ctx.suspend().catch(() => undefined).finally(() => {
          if (this.suspendPending === pending) this.suspendPending = null;
          if (!this.disposed && typeof document !== 'undefined' && document.visibilityState === 'visible') {
            this.resumeContext();
          }
        });
        this.suspendPending = pending;
      }
    } else if (this.suspendPending) {
      void this.suspendPending.then(() => {
        if (!this.disposed && (typeof document === 'undefined' || document.visibilityState === 'visible')) {
          this.resumeContext();
        }
      });
    } else {
      this.resumeContext();
    }
  };

  private readonly onFocus = (): void => {
    if (this.disposed) return;
    this.resumeContext();
    if (this.shouldPlayMusic() && this.ctx?.state === 'running' && !this.activeSource && !this.loadingTrackId) {
      this.syncMusic();
    }
  };

  private readonly onStateChange = (): void => {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    const state = ctx.state as string;
    const prev = this.lastCtxState;
    this.lastCtxState = state;

    if (state === 'interrupted') {
      this.wasInterrupted = true;
      return;
    }

    if (state === 'running') {
      this.applyGains(true);
      if (this.wasInterrupted || prev === 'interrupted') {
        this.wasInterrupted = false;
        // iOS Safari can silently stall pre-interruption AudioBufferSourceNodes
        // after returning from "interrupted"; rebuild cleanly so playback never drops.
        if (this.shouldPlayMusic()) {
          this.musicToken += 1;
          this.loadingTrackId = null;
          this.stopCurrentTrack(false);
          this.syncMusic();
        }
        return;
      }
      this.syncMusic();
      return;
    }

    if (
      state === 'suspended' &&
      !this.suspendPending &&
      (typeof document === 'undefined' || document.visibilityState !== 'hidden')
    ) {
      this.resumeContext();
    }
  };

  private readonly onGesture = (): void => {
    this.loadRetryCount = 0;
    this.consecutiveEndRestarts = 0;
    this.resumeContext();
    if (this.shouldPlayMusic() && !this.activeSource && !this.loadingTrackId) {
      this.syncMusic();
    }
  };

  constructor(settings?: Partial<SoundSettings>) {
    if (settings) this.settings = { ...this.settings, ...settings };
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  unlock(): void {
    if (this.disposed) return;
    if (!this.ctx) {
      if (!this.createContext()) return;
    }
    const ctx = this.ctx;
    if (!ctx) return;

    if (!this.unlocked) {
      this.unlocked = true;
      // iOS Safari: a silent 1-sample buffer started inside the gesture unlocks output.
      try {
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
      } catch {
        /* ignore */
      }
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.onVisibility);
        document.addEventListener('pointerdown', this.onGesture, { passive: true });
        document.addEventListener('touchend', this.onGesture, { passive: true });
        document.addEventListener('keydown', this.onGesture);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('pageshow', this.onVisibility);
        window.addEventListener('focus', this.onFocus);
      }
    }
    this.loadRetryCount = 0;
    this.resumeContext();
    this.syncMusic();
  }

  updateSettings(settings: SoundSettings): void {
    this.settings = {
      sfxEnabled: settings.sfxEnabled,
      musicEnabled: settings.musicEnabled,
      sfxVolume: clamp01(settings.sfxVolume),
      musicVolume: clamp01(settings.musicVolume),
    };
    this.applyGains();
    this.syncMusic();
  }

  setMusicTrack(track: MusicTrackId): void {
    if (this.currentTrack === track && (this.activeTrackId === track || this.loadingTrackId === track)) return;
    this.currentTrack = track;
    this.loadRetryCount = 0;
    this.consecutiveEndRestarts = 0;
    this.syncMusic();
  }

  startMusic(): void {
    this.musicWanted = true;
    this.loadRetryCount = 0;
    this.consecutiveEndRestarts = 0;
    this.syncMusic();
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.syncMusic();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clearTimers();
    this.stopCurrentTrack(false);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('pointerdown', this.onGesture);
      document.removeEventListener('touchend', this.onGesture);
      document.removeEventListener('keydown', this.onGesture);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pageshow', this.onVisibility);
      window.removeEventListener('focus', this.onFocus);
    }
    const ctx = this.ctx;
    if (ctx && typeof ctx.removeEventListener === 'function') {
      ctx.removeEventListener('statechange', this.onStateChange);
    }
    this.ctx = null;
    this.suspendPending = null;
    this.resumePending = null;
    this.lastCtxState = null;
    this.wasInterrupted = false;
    this.lastSfxGain = null;
    this.lastMusicGain = null;
    this.loadingTrackId = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.noiseBuffer = null;
    this.trackBuffers.clear();
    this.trackLoopMeta.clear();
    this.trackLoads.clear();
    this.lastPlayed.clear();
    if (ctx && ctx.state !== 'closed') {
      void ctx.close().catch(() => undefined);
    }
  }

  private createContext(): boolean {
    if (typeof window === 'undefined') return false;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return false;
    let ctx: AudioContext;
    try {
      ctx = new Ctor({ latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new Ctor();
      } catch {
        return false;
      }
    }

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 6;
    compressor.knee.value = 10;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.22;

    const master = ctx.createGain();
    master.gain.value = 0.9;

    const sfxBus = ctx.createGain();
    const musicBus = ctx.createGain();
    sfxBus.gain.value = 0;
    musicBus.gain.value = 0;

    sfxBus.connect(compressor);
    musicBus.connect(compressor);
    compressor.connect(master);
    master.connect(ctx.destination);

    // 1s of white noise, reused for every noise burst.
    const len = Math.floor(ctx.sampleRate);
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.ctx = ctx;
    this.lastCtxState = ctx.state as string;
    if (typeof ctx.addEventListener === 'function') {
      ctx.addEventListener('statechange', this.onStateChange);
    }
    this.sfxBus = sfxBus;
    this.musicBus = musicBus;
    this.noiseBuffer = noise;
    this.applyGains(true);
    return true;
  }

  private resumeContext(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const state = ctx.state as string;
    if (state !== 'running' && state !== 'closed') {
      if (this.resumePending) return;
      const pending = ctx
        .resume()
        .then(() => {
          if (this.disposed || this.ctx !== ctx) return;
          if (ctx.state === 'running') {
            this.applyGains(true);
            this.syncMusic();
          }
        })
        .catch(() => undefined)
        .finally(() => {
          if (this.resumePending === pending) this.resumePending = null;
        });
      this.resumePending = pending;
    }
  }

  private rampGain(param: AudioParam, target: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (ctx.state !== 'running') {
      param.cancelScheduledValues(now);
      param.setValueAtTime(target, now);
      return;
    }
    const hold = (param as AudioParam & { cancelAndHoldAtTime?: (t: number) => AudioParam }).cancelAndHoldAtTime;
    if (typeof hold === 'function') {
      try {
        hold.call(param, now);
      } catch {
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
      }
    } else {
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
    }
    param.linearRampToValueAtTime(target, now + RAMP);
  }

  private applyGains(force = false): void {
    if (this.sfxBus) {
      const target = this.settings.sfxEnabled ? this.settings.sfxVolume : 0;
      if (force || this.lastSfxGain !== target) {
        this.lastSfxGain = target;
        this.rampGain(this.sfxBus.gain, target);
      }
    }
    if (this.musicBus) {
      const on = this.musicWanted && this.settings.musicEnabled;
      const target = on ? this.settings.musicVolume * 0.55 : 0;
      if (force || this.lastMusicGain !== target) {
        this.lastMusicGain = target;
        this.rampGain(this.musicBus.gain, target);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Synthesis primitives
  // ---------------------------------------------------------------------------

  /** Returns the start time if SFX may play now, else null. */
  private sfxTime(): number | null {
    const ctx = this.ctx;
    if (!ctx || this.disposed || !this.settings.sfxEnabled || this.settings.sfxVolume <= 0) return null;
    if (ctx.state !== 'running') {
      this.resumeContext();
      return null;
    }
    return ctx.currentTime + 0.005;
  }

  private rateLimited(key: string, minGapSec: number): boolean {
    const ctx = this.ctx;
    if (!ctx) return true;
    const now = ctx.currentTime;
    const last = this.lastPlayed.get(key);
    if (last !== undefined && now - last < minGapSec) return true;
    this.lastPlayed.set(key, now);
    return false;
  }

  private tone(o: ToneOpts): void {
    const ctx = this.ctx;
    const dest = o.dest ?? this.sfxBus;
    if (!ctx || !dest) return;
    const attack = Math.max(0.001, o.attack ?? 0.004);
    const end = o.t + Math.max(o.dur, attack + 0.01);

    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, o.t);
    if (o.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), o.t + (o.glide ?? o.dur));
    }
    if (o.detune) osc.detune.setValueAtTime(o.detune, o.t);

    const g = ctx.createGain();
    g.gain.setValueAtTime(SILENT, o.t);
    g.gain.linearRampToValueAtTime(Math.max(SILENT, o.gain), o.t + attack);
    g.gain.exponentialRampToValueAtTime(SILENT, end);

    let head: AudioNode = osc;
    let filter: BiquadFilterNode | null = null;
    if (o.lowpass !== undefined) {
      filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(o.lowpass, o.t);
      filter.Q.value = 0.7;
      osc.connect(filter);
      head = filter;
    }
    head.connect(g);
    g.connect(dest);

    osc.start(o.t);
    osc.stop(end + 0.03);
    osc.onended = () => {
      osc.disconnect();
      filter?.disconnect();
      g.disconnect();
    };
  }

  private noise(o: NoiseOpts): void {
    const ctx = this.ctx;
    const dest = o.dest ?? this.sfxBus;
    if (!ctx || !dest || !this.noiseBuffer) return;
    const attack = Math.max(0.001, o.attack ?? 0.002);
    const end = o.t + Math.max(o.dur, attack + 0.01);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filter;
    filter.frequency.setValueAtTime(o.freq, o.t);
    if (o.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), end);
    }
    filter.Q.value = o.q ?? 1;

    const g = ctx.createGain();
    g.gain.setValueAtTime(SILENT, o.t);
    g.gain.linearRampToValueAtTime(Math.max(SILENT, o.gain), o.t + attack);
    g.gain.exponentialRampToValueAtTime(SILENT, end);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    const offset = Math.random() * 0.5;
    src.start(o.t, offset);
    src.stop(end + 0.03);
    src.onended = () => {
      src.disconnect();
      filter.disconnect();
      g.disconnect();
    };
  }

  /** Warm resonant marimba: sine fundamental + soft 4x mallet partial. */
  private marimba(freq: number, t: number, gain: number, dur = 0.45, dest?: AudioNode): void {
    this.tone({ freq, t, dur, gain, type: 'sine', attack: 0.002, dest });
    this.tone({ freq: freq * 4, t, dur: Math.min(0.06, dur), gain: gain * 0.18, type: 'sine', attack: 0.001, dest });
    this.tone({ freq: freq * 2, t, dur: dur * 0.35, gain: gain * 0.12, type: 'triangle', attack: 0.002, dest });
  }

  /** Crystalline glass bell: fundamental + 2x/3x shimmer that decays fast. */
  private bell(freq: number, t: number, gain: number, dur = 0.6, dest?: AudioNode): void {
    this.tone({ freq, t, dur, gain, type: 'sine', attack: 0.002, dest });
    this.tone({ freq: freq * 2, t, dur: dur * 0.45, gain: gain * 0.38, type: 'sine', attack: 0.001, detune: 4, dest });
    this.tone({ freq: freq * 3, t, dur: dur * 0.25, gain: gain * 0.2, type: 'sine', attack: 0.001, detune: -6, dest });
  }

  /** Airy high sparkle shimmer: quick random high bell pings + a hiss. */
  private shimmer(t: number, count: number, gain: number, baseMidi = 96, spread = 0.035): void {
    const pent = [0, 2, 4, 7, 9, 12];
    for (let i = 0; i < count; i++) {
      const m = baseMidi + pent[Math.floor(Math.random() * pent.length)];
      this.tone({ freq: mtof(m), t: t + i * spread, dur: 0.18, gain: gain * (1 - i / (count * 1.4)), type: 'sine', attack: 0.001 });
    }
    this.noise({ t, dur: 0.12 + count * spread, gain: gain * 0.35, filter: 'highpass', freq: 7000, q: 0.7, attack: 0.01 });
  }

  // ---------------------------------------------------------------------------
  // Foley
  // ---------------------------------------------------------------------------

  playSelect(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('select', 0.03)) return;
    this.tone({ freq: mtof(84), t, dur: 0.09, gain: 0.16, type: 'sine', attack: 0.001 });
    this.tone({ freq: mtof(91) * 2, t, dur: 0.04, gain: 0.05, type: 'sine', attack: 0.001 });
    this.noise({ t, dur: 0.025, gain: 0.05, filter: 'bandpass', freq: 3200, q: 3 });
  }

  playSwap(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('swap', 0.03)) return;
    this.noise({ t, dur: 0.16, gain: 0.16, filter: 'bandpass', freq: 900, freqEnd: 3800, q: 2.2, attack: 0.03 });
    this.tone({ freq: mtof(67), freqEnd: mtof(79), t, dur: 0.12, gain: 0.05, type: 'sine', attack: 0.01 });
  }

  playInvalidSwap(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('invalid', 0.05)) return;
    for (let i = 0; i < 2; i++) {
      const s = t + i * 0.11;
      this.tone({ freq: mtof(57 - i * 3), freqEnd: mtof(50 - i * 3), glide: 0.09, t: s, dur: 0.13, gain: 0.2, type: 'triangle', attack: 0.003, lowpass: 1400 });
    }
  }

  playMatch(cascade: number, count: number): void {
    const t = this.sfxTime();
    if (t === null) return;
    const idx = clamp(Math.round((Number.isFinite(cascade) ? cascade : 1) - 1), 0, CASCADE_MIDI.length - 1);
    const freq = mtof(CASCADE_MIDI[idx]);

    // Marimba fundamental.
    this.marimba(freq, t, 0.28, 0.42);
    // Glass bell harmonic layer.
    this.tone({ freq: freq * 2, t, dur: 0.28, gain: 0.08, type: 'sine', attack: 0.001, detune: 3 });
    this.tone({ freq: freq * 3, t, dur: 0.14, gain: 0.04, type: 'sine', attack: 0.001, detune: -5 });
    // Bubbly jelly-pop sweep.
    this.tone({ freq: freq * 0.5, freqEnd: freq * 1.5, glide: 0.06, t, dur: 0.09, gain: 0.1, type: 'sine', attack: 0.002 });

    if (count >= 4) {
      const h = t + 0.035;
      this.bell(freq * Math.pow(2, 4 / 12), h, 0.09, 0.4); // major third
      if (count >= 5) this.bell(freq * Math.pow(2, 7 / 12), h + 0.03, 0.08, 0.45); // fifth
      this.shimmer(h + 0.04, 3, 0.03);
    }
  }

  playLand(intensity = 1): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('land', 0.032)) return;
    const k = clamp(Number.isFinite(intensity) ? intensity : 1, 0.2, 1.5);
    const jitter = Math.pow(2, (Math.random() * 2 - 1) * (2.5 / 12));
    const f = 260 * jitter;
    this.tone({ freq: f * 1.6, freqEnd: f, glide: 0.05, t, dur: 0.09, gain: 0.09 * k, type: 'sine', attack: 0.002 });
    this.tone({ freq: f * 0.5, t, dur: 0.06, gain: 0.05 * k, type: 'triangle', attack: 0.002, lowpass: 600 });
  }

  playSpecialSpawn(special: SpecialType): void {
    const t = this.sfxTime();
    if (t === null) return;
    let notes: number[];
    let step = 0.055;
    switch (special) {
      case 'striped-h':
      case 'striped-v':
        notes = [79, 84, 88, 91];
        break;
      case 'wrapped':
        notes = [72, 76, 79, 84, 88];
        step = 0.06;
        break;
      case 'color-bomb':
        notes = [72, 76, 79, 83, 86, 91, 96];
        step = 0.045;
        break;
      case 'seeker':
        // Cheerful bee-buzz arpeggio: a bouncy G-major pentatonic hop up and a skip back.
        notes = [79, 83, 86, 91, 88, 95];
        step = 0.05;
        break;
      default:
        notes = [84, 88];
    }
    notes.forEach((m, i) => this.bell(mtof(m), t + i * step, 0.1, 0.4));
    if (special === 'wrapped') this.tone({ freq: mtof(48), t, dur: 0.25, gain: 0.12, type: 'sine', attack: 0.004 });
    if (special === 'color-bomb') {
      this.tone({ freq: mtof(60), freqEnd: mtof(84), glide: 0.3, t, dur: 0.35, gain: 0.06, type: 'triangle', attack: 0.02, lowpass: 3000 });
    }
    if (special === 'seeker') {
      // Soft wing flutter under the arpeggio.
      for (let i = 0; i < 6; i++) {
        this.tone({ freq: mtof(i % 2 ? 86 : 83), t: t + i * 0.024, dur: 0.035, gain: 0.035, type: 'triangle', attack: 0.002, lowpass: 5200 });
      }
    }
    this.shimmer(t + notes.length * step, special === 'color-bomb' ? 6 : 3, 0.035);
  }

  playStripedBlast(mega = false): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('striped', 0.04)) return;
    const dur = mega ? 0.38 : 0.24;
    // Laser whip: falling harmonic sweep, two partials.
    this.tone({ freq: 2400, freqEnd: 320, glide: dur * 0.9, t, dur, gain: 0.11, type: 'sawtooth', attack: 0.002, lowpass: 4200 });
    this.tone({ freq: 1800, freqEnd: 600, glide: dur * 0.8, t, dur: dur * 0.9, gain: 0.08, type: 'sine', attack: 0.002 });
    this.noise({ t, dur: dur * 0.8, gain: 0.07, filter: 'bandpass', freq: 5000, freqEnd: 1200, q: 3 });
    if (mega) {
      this.tone({ freq: mtof(36), freqEnd: mtof(31), t, dur: 0.4, gain: 0.22, type: 'sine', attack: 0.003 });
      this.tone({ freq: 1200, freqEnd: 180, glide: 0.3, t: t + 0.03, dur: 0.34, gain: 0.07, type: 'square', attack: 0.002, lowpass: 2400 });
    }
    this.shimmer(t + dur * 0.5, mega ? 6 : 4, 0.035, mega ? 91 : 96);
  }

  playWrappedBlast(stage: 1 | 2, mega = false): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('wrapped', 0.04)) return;
    const big = (stage === 2 ? 1.2 : 1) * (mega ? 1.3 : 1);
    const root = stage === 2 ? 50 : 45;
    // Sub thump.
    this.tone({ freq: mtof(root + 12), freqEnd: mtof(root - 7), glide: 0.18, t, dur: 0.32 * big, gain: 0.32 * Math.min(big, 1.25), type: 'sine', attack: 0.002 });
    // Wrapper crinkle.
    for (let i = 0; i < 4; i++) {
      this.noise({ t: t + i * 0.018 + Math.random() * 0.008, dur: 0.03, gain: 0.07 * big, filter: 'highpass', freq: stage === 2 ? 5200 : 4200, q: 0.8 });
    }
    this.noise({ t, dur: 0.18 * big, gain: 0.06, filter: 'lowpass', freq: 1800, freqEnd: 300, q: 0.7 });
    // Sparkle burst.
    const chord = stage === 2 ? [86, 91, 95] : [84, 88, 91];
    chord.forEach((m, i) => this.bell(mtof(m), t + 0.04 + i * 0.025, 0.06 * big, 0.35));
    if (mega) this.shimmer(t + 0.1, 6, 0.035);
  }

  playColorBombZap(stepIndex = 0): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('zap', 0.022)) return;
    const step = Math.max(0, Math.floor(Number.isFinite(stepIndex) ? stepIndex : 0));
    const m = CASCADE_MIDI[Math.min(step, CASCADE_MIDI.length - 1)] + (step >= CASCADE_MIDI.length ? 12 : 0);
    const f = mtof(Math.min(m, 103));
    this.tone({ freq: f * 0.75, freqEnd: f, glide: 0.03, t, dur: 0.18, gain: 0.08, type: 'triangle', attack: 0.001 });
    this.bell(f, t + 0.01, 0.06, 0.28);
    this.noise({ t, dur: 0.05, gain: 0.04, filter: 'bandpass', freq: 6500, q: 4 });
  }

  /**
   * Sugar Bee launch: a fluttering-wing trill that climbs into a marimba + glass
   * bell landing, over an airy upward whoosh. Launches close together step up a
   * pentatonic ladder and get quieter, so a Color Bomb + Seeker swarm plays as a
   * rising, musical run instead of a harsh pile-up.
   */
  playSeekerLaunch(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('seeker', 0.045)) return;
    this.seekerStep = t - this.lastSeekerAt < 0.7 ? this.seekerStep + 1 : 0;
    this.lastSeekerAt = t;
    const step = this.seekerStep;
    const swarm = 1 / Math.sqrt(1 + step * 0.6);
    // G4 A4 B4 D5 E5 G5, then the same ladder an octave up (capped).
    const root = CASCADE_MIDI[step % 6] - 5 + (step >= 6 ? 12 : 0);

    // Fluttering wing trill: quick alternating whole steps gliding upward.
    const flaps = 7;
    for (let i = 0; i < flaps; i++) {
      const m = root + (i % 2 ? 2 : 0) + (i / flaps) * 7;
      this.tone({ freq: mtof(m), t: t + i * 0.021, dur: 0.04, gain: 0.05 * swarm * (0.6 + 0.4 * (i / flaps)), type: 'triangle', attack: 0.002, lowpass: 4800 });
    }
    // Airy whoosh rising with the bee.
    this.noise({ t, dur: 0.26, gain: 0.05 * swarm, filter: 'bandpass', freq: 900, freqEnd: 6200, q: 1.6, attack: 0.04 });
    // Sparkly landing: marimba an octave up, bell fifth and octave above that.
    const land = t + flaps * 0.021;
    this.marimba(mtof(root + 12), land, 0.13 * swarm, 0.32);
    this.bell(mtof(root + 19), land + 0.03, 0.055 * swarm, 0.38);
    if (step < 4) this.bell(mtof(root + 24), land + 0.06, 0.04 * swarm, 0.34);
    if (step === 0) this.shimmer(land + 0.05, 3, 0.022, 98, 0.03);
  }

  playBoardWipe(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('wipe', 0.2)) return;
    // Lush rainbow chord swell (Cmaj9).
    const chord = [48, 60, 64, 67, 71, 74];
    chord.forEach((m, i) => {
      this.tone({ freq: mtof(m), t, dur: 1.4, gain: 0.07, type: 'triangle', attack: 0.25, detune: i % 2 ? 5 : -5, lowpass: 2600 });
      this.tone({ freq: mtof(m), t, dur: 1.3, gain: 0.04, type: 'sine', attack: 0.3 });
    });
    this.tone({ freq: mtof(36), t, dur: 0.9, gain: 0.22, type: 'sine', attack: 0.005 });
    // Sweeping shimmer cascade upward.
    const run = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100];
    run.forEach((m, i) => this.bell(mtof(m), t + 0.08 + i * 0.045, 0.05, 0.4));
    this.noise({ t, dur: 1.0, gain: 0.05, filter: 'bandpass', freq: 1200, freqEnd: 9000, q: 1.2, attack: 0.3 });
  }

  playFrostingCrunch(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('frosting', 0.035)) return;
    for (let i = 0; i < 5; i++) {
      this.noise({ t: t + i * 0.014 + Math.random() * 0.006, dur: 0.02 + Math.random() * 0.015, gain: 0.08, filter: 'highpass', freq: 3000 + Math.random() * 3000, q: 1 });
    }
    // Woody snap.
    this.tone({ freq: 1100, freqEnd: 650, glide: 0.03, t, dur: 0.05, gain: 0.08, type: 'triangle', attack: 0.001 });
  }

  playJellyClear(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('jelly', 0.03)) return;
    this.tone({ freq: 330, freqEnd: 900, glide: 0.08, t, dur: 0.13, gain: 0.14, type: 'sine', attack: 0.003 });
    this.bell(mtof(88), t + 0.06, 0.06, 0.32);
  }

  playLockBreak(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('lock', 0.035)) return;
    // Metallic snap: inharmonic pair + click.
    this.tone({ freq: 1560, t, dur: 0.08, gain: 0.06, type: 'square', attack: 0.001, lowpass: 5000 });
    this.tone({ freq: 2210, t, dur: 0.06, gain: 0.05, type: 'sine', attack: 0.001 });
    this.noise({ t, dur: 0.03, gain: 0.1, filter: 'bandpass', freq: 2800, q: 2 });
    // Release chime.
    this.bell(mtof(84), t + 0.05, 0.07, 0.35);
    this.bell(mtof(91), t + 0.1, 0.05, 0.35);
  }

  playChocolateSpread(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('choco', 0.06)) return;
    this.tone({ freq: 140, freqEnd: 95, glide: 0.28, t, dur: 0.32, gain: 0.16, type: 'sine', attack: 0.02 });
    this.tone({ freq: 210, freqEnd: 150, glide: 0.25, t: t + 0.04, dur: 0.26, gain: 0.07, type: 'triangle', attack: 0.02, lowpass: 700 });
    this.tone({ freq: 180, freqEnd: 260, glide: 0.06, t: t + 0.22, dur: 0.1, gain: 0.07, type: 'sine', attack: 0.004 });
  }

  playIngredientCollect(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('ingredient', 0.08)) return;
    // Joyful rising harp triad (plucked triangle + bell).
    [72, 76, 79, 84].forEach((m, i) => {
      const s = t + i * 0.07;
      this.tone({ freq: mtof(m), t: s, dur: 0.6, gain: 0.12, type: 'triangle', attack: 0.002, lowpass: 3500 });
      this.tone({ freq: mtof(m) * 2, t: s, dur: 0.25, gain: 0.04, type: 'sine', attack: 0.001 });
    });
    this.shimmer(t + 0.3, 4, 0.03);
  }

  playCallout(word: PraiseWord): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('callout', 0.15)) return;
    const level: Record<PraiseWord, number> = {
      'Snappy!': 0,
      'Juicy!': 1,
      'Yummy!': 2,
      'Spectacular!': 3,
      'Sugar Snap!': 4,
    };
    const lv = level[word] ?? 0;
    const arps: readonly (readonly number[])[] = [
      [79, 84],
      [76, 79, 84],
      [72, 76, 79, 84, 88],
      [72, 76, 79, 84, 88, 91],
      [72, 76, 79, 84, 88, 91, 96],
    ];
    const notes = arps[lv];
    const step = lv >= 3 ? 0.06 : 0.075;
    notes.forEach((m, i) => this.bell(mtof(m), t + i * step, 0.09, 0.5));
    const end = t + notes.length * step;
    // Resolving chord.
    const chord = lv >= 3 ? [60, 64, 67, 72] : [72, 76, 79];
    chord.forEach((m) => this.marimba(mtof(m), end, 0.07 + lv * 0.01, 0.6));
    if (lv >= 2) this.tone({ freq: mtof(48), t: end, dur: 0.6, gain: 0.14, type: 'sine', attack: 0.004 });
    if (lv >= 1) this.shimmer(end, 2 + lv * 2, 0.03);
    if (lv === 4) {
      chord.forEach((m) => this.tone({ freq: mtof(m), t: end, dur: 1.4, gain: 0.05, type: 'triangle', attack: 0.2, lowpass: 2400 }));
    }
  }

  playShuffle(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('shuffle', 0.3)) return;
    const run = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81, 84, 81, 79, 76, 74, 72];
    run.forEach((m, i) => {
      this.tone({ freq: mtof(m), t: t + i * 0.035, dur: 0.35, gain: 0.07, type: 'triangle', attack: 0.002, lowpass: 3200 });
    });
    this.noise({ t, dur: 0.6, gain: 0.04, filter: 'bandpass', freq: 600, freqEnd: 3000, q: 1.5, attack: 0.15 });
  }

  playBooster(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('booster', 0.1)) return;
    [84, 91, 88, 96].forEach((m, i) => this.bell(mtof(m), t + i * 0.05, 0.08, 0.45));
    this.shimmer(t + 0.15, 5, 0.035);
  }

  playStar(starNumber: 1 | 2 | 3): void {
    const t = this.sfxTime();
    if (t === null) return;
    // C6 -> E6 -> G6 + C7
    const notes = starNumber === 1 ? [84] : starNumber === 2 ? [88] : [91, 96];
    notes.forEach((m, i) => this.bell(mtof(m), t + i * 0.03, 0.13, 0.9));
    this.bell(mtof(notes[0] - 12), t, 0.05, 0.6);
    this.shimmer(t + 0.05, 2 + starNumber, 0.03);
  }

  playVictory(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('victory', 1)) return;
    const beat = 0.2;
    const lines: ReadonlyArray<{ mel: number; bass: number }> = [
      { mel: 72, bass: 48 },
      { mel: 76, bass: 52 },
      { mel: 79, bass: 55 },
    ];
    lines.forEach((b, i) => {
      const s = t + i * beat;
      this.marimba(mtof(b.mel), s, 0.16, 0.35);
      this.bell(mtof(b.mel + 12), s, 0.05, 0.3);
      this.marimba(mtof(b.bass), s, 0.12, 0.3);
    });
    // Beat 4: held C major chord, bells, bass.
    const s = t + 3 * beat;
    [72, 76, 79, 84].forEach((m) => {
      this.marimba(mtof(m), s, 0.1, 0.9);
      this.tone({ freq: mtof(m), t: s, dur: 1.5, gain: 0.05, type: 'triangle', attack: 0.08, lowpass: 2800 });
    });
    this.bell(mtof(96), s + 0.02, 0.08, 1.1);
    this.tone({ freq: mtof(36), t: s, dur: 1.0, gain: 0.2, type: 'sine', attack: 0.005 });
    this.shimmer(s + 0.05, 8, 0.03);
  }

  playDefeat(): void {
    const t = this.sfxTime();
    if (t === null || this.rateLimited('defeat', 1)) return;
    const notes = [67, 64, 62, 60];
    notes.forEach((m, i) => {
      const s = t + i * 0.28;
      const last = i === notes.length - 1;
      this.tone({ freq: mtof(m), t: s, dur: last ? 1.1 : 0.5, gain: 0.14, type: 'sine', attack: 0.004 });
      this.tone({ freq: mtof(m) * 4, t: s, dur: 0.05, gain: 0.02, type: 'sine', attack: 0.001 });
    });
    const end = t + 3 * 0.28;
    [48, 55, 64].forEach((m) => this.tone({ freq: mtof(m), t: end, dur: 1.3, gain: 0.05, type: 'triangle', attack: 0.1, lowpass: 900 }));
  }

  // ---------------------------------------------------------------------------
  // Studio MP3 Music Jukebox (endless Web Audio looping + seamless crossfade)
  // ---------------------------------------------------------------------------

  private shouldPlayMusic(): boolean {
    return this.musicWanted && this.settings.musicEnabled && this.settings.musicVolume > 0;
  }

  private clearCrossfadeTimer(): void {
    if (this.crossfadeTimer !== null) {
      clearTimeout(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private clearWatchdog(): void {
    if (this.watchdogTimer !== null) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearCrossfadeTimer();
    this.clearRetryTimer();
    this.clearWatchdog();
  }

  private ensureWatchdog(): void {
    if (this.watchdogTimer !== null || this.disposed) return;
    this.watchdogTimer = setInterval(() => {
      if (this.disposed) {
        this.clearWatchdog();
        return;
      }
      if (!this.shouldPlayMusic()) {
        this.clearWatchdog();
        return;
      }
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const ctx = this.ctx;
      if (!ctx || !this.unlocked) return;
      const state = ctx.state as string;
      if (state === 'interrupted' || (state === 'suspended' && !this.suspendPending)) {
        this.resumeContext();
      } else if (state === 'running' && !this.activeSource && !this.loadingTrackId) {
        this.syncMusic();
      }
    }, WATCHDOG_INTERVAL_MS);
  }

  private syncMusic(): void {
    this.applyGains();
    const shouldPlay = this.shouldPlayMusic();
    if (shouldPlay && this.ctx && this.unlocked && !this.disposed) {
      this.ensureWatchdog();
      if (this.activeTrackId === this.currentTrack && this.activeSource) return;
      if (this.loadingTrackId === this.currentTrack) return;
      void this.playTrack(this.currentTrack);
    } else if (!shouldPlay) {
      this.musicToken += 1;
      this.loadingTrackId = null;
      this.clearTimers();
      this.stopCurrentTrack(true);
    }
  }

  private loadTrackBuffer(track: MusicTrackId): Promise<AudioBuffer | null> {
    const cached = this.trackBuffers.get(track);
    if (cached) return Promise.resolve(cached);
    const existing = this.trackLoads.get(track);
    if (existing) return existing;
    const ctx = this.ctx;
    if (!ctx || typeof fetch === 'undefined') return Promise.resolve(null);

    const pending = fetch(audioTrackUrl(track))
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .then((buf) => {
        this.trackBuffers.set(track, buf);
        this.trackLoopMeta.set(track, analyzeLoopMetadata(buf));
        this.trackLoads.delete(track);
        return buf;
      })
      .catch(() => {
        this.trackLoads.delete(track);
        return null;
      });
    this.trackLoads.set(track, pending);
    return pending;
  }

  private getLoopMeta(track: MusicTrackId, buf: AudioBuffer): TrackLoopMeta {
    let meta = this.trackLoopMeta.get(track);
    if (!meta) {
      meta = analyzeLoopMetadata(buf);
      this.trackLoopMeta.set(track, meta);
    }
    return meta;
  }

  private async playTrack(track: MusicTrackId): Promise<void> {
    const token = ++this.musicToken;
    this.loadingTrackId = track;
    this.clearRetryTimer();
    const buf = await this.loadTrackBuffer(track);
    if (this.loadingTrackId === track) {
      this.loadingTrackId = null;
    }
    if (this.disposed || token !== this.musicToken) return;
    if (!buf) {
      if (this.shouldPlayMusic() && this.loadRetryCount < MAX_LOAD_RETRIES) {
        const delayMs = 1500 * Math.pow(2, this.loadRetryCount);
        this.loadRetryCount += 1;
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (!this.disposed && this.shouldPlayMusic() && !this.activeSource) {
            this.syncMusic();
          }
        }, delayMs);
      }
      return;
    }
    this.loadRetryCount = 0;
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || !this.shouldPlayMusic()) return;

    this.stopCurrentTrack(true);
    const meta = this.getLoopMeta(track, buf);
    this.startLoopSource(track, buf, meta, TRACK_FADE_SEC);
  }

  private startLoopSource(track: MusicTrackId, buf: AudioBuffer, meta: TrackLoopMeta, fadeInSec: number): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus || this.disposed) return;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    // Always arm native Web Audio looping on the audio thread so music never stops
    // even if JS timers are throttled or paused in the background.
    src.loop = true;
    if (meta.loopEnd > meta.loopStart && meta.loopEnd <= buf.duration) {
      src.loopStart = meta.loopStart;
      src.loopEnd = meta.loopEnd;
    }

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    if (ctx.state === 'running' && fadeInSec > 0) {
      gain.gain.setValueAtTime(SILENT, now);
      gain.gain.linearRampToValueAtTime(1, now + fadeInSec);
    } else {
      gain.gain.setValueAtTime(1, now);
    }

    src.connect(gain);
    gain.connect(bus);
    src.start(now, meta.loopStart);

    const startedAtMs = Date.now();
    this.activeSource = src;
    this.activeTrackGain = gain;
    this.activeTrackId = track;
    this.activeTrackStartedAt = now;

    src.onended = () => {
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      try {
        gain.disconnect();
      } catch {
        /* ignore */
      }
      // If this source was still the active one, it ended unexpectedly (e.g. Safari/iOS
      // audio route change or hardware interrupt) — clear zombie ref and recover automatically.
      if (this.activeSource === src) {
        this.activeSource = null;
        this.activeTrackGain = null;
        this.activeTrackId = null;
        this.clearCrossfadeTimer();
        if (!this.disposed && this.shouldPlayMusic()) {
          this.scheduleUnexpectedEndRecovery(startedAtMs);
        }
      }
    };

    if (meta.needsCrossfade && meta.crossfadeSec > 0) {
      this.scheduleNextCrossfade(track, buf, meta);
    }
  }

  private scheduleUnexpectedEndRecovery(startedAtMs: number): void {
    // Reset backoff counter whenever a track played smoothly for at least 3 seconds.
    if (Date.now() - startedAtMs >= 3000) {
      this.consecutiveEndRestarts = 0;
    }
    this.consecutiveEndRestarts += 1;
    // Immediate recovery on the first unexpected stop, with gentle backoff if a device
    // keeps dropping audio repeatedly.
    const delayMs = this.consecutiveEndRestarts <= 1 ? 60 : Math.min(2000, 150 * this.consecutiveEndRestarts);
    this.clearRetryTimer();
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.disposed || !this.shouldPlayMusic()) return;
      this.resumeContext();
      this.syncMusic();
    }, delayMs);
  }

  private scheduleNextCrossfade(track: MusicTrackId, buf: AudioBuffer, meta: TrackLoopMeta): void {
    this.clearCrossfadeTimer();
    const ctx = this.ctx;
    if (!ctx || this.disposed || !meta.needsCrossfade) return;
    const loopDur = meta.loopEnd - meta.loopStart;
    if (loopDur <= meta.crossfadeSec + 1) return;

    const elapsed = ((ctx.currentTime - this.activeTrackStartedAt) % loopDur + loopDur) % loopDur;
    const remaining = loopDur - elapsed;
    const waitSec = Math.max(0.15, remaining - meta.crossfadeSec);

    this.crossfadeTimer = setTimeout(() => {
      this.crossfadeTimer = null;
      this.performLoopCrossfade(track, buf, meta);
    }, Math.round(waitSec * 1000));
  }

  private performLoopCrossfade(track: MusicTrackId, buf: AudioBuffer, meta: TrackLoopMeta): void {
    if (this.disposed || !this.shouldPlayMusic()) return;
    const ctx = this.ctx;
    const prevSrc = this.activeSource;
    const prevGain = this.activeTrackGain;
    if (!ctx || !prevSrc || !prevGain || this.activeTrackId !== track) return;

    if (ctx.state !== 'running') {
      // Context is paused/suspended; reschedule and let native src.loop protect playback.
      this.crossfadeTimer = setTimeout(() => {
        this.crossfadeTimer = null;
        this.performLoopCrossfade(track, buf, meta);
      }, 1000);
      return;
    }

    const loopDur = meta.loopEnd - meta.loopStart;
    const elapsed = ((ctx.currentTime - this.activeTrackStartedAt) % loopDur + loopDur) % loopDur;
    const remaining = loopDur - elapsed;
    // Account for AudioContext clock pauses while tab was hidden: if we aren't near
    // the fade-out tail yet, simply re-arm the timer for the real AudioContext position.
    if (remaining > meta.crossfadeSec + 0.35) {
      this.scheduleNextCrossfade(track, buf, meta);
      return;
    }

    // Hand off seamlessly: clear active refs before stopping prevSrc so its onended
    // knows this was an intentional overlap crossfade.
    this.activeSource = null;
    this.activeTrackGain = null;
    this.activeTrackId = null;

    const fadeSec = Math.min(meta.crossfadeSec, Math.max(0.25, remaining));
    const now = ctx.currentTime;
    try {
      prevGain.gain.cancelScheduledValues(now);
      prevGain.gain.setValueAtTime(Math.max(SILENT, prevGain.gain.value), now);
      prevGain.gain.linearRampToValueAtTime(SILENT, now + fadeSec);
      prevSrc.stop(now + fadeSec + 0.05);
    } catch {
      try {
        prevSrc.stop();
      } catch {
        /* ignore */
      }
    }

    this.startLoopSource(track, buf, meta, fadeSec);
  }

  private stopCurrentTrack(fade: boolean): void {
    this.clearCrossfadeTimer();
    const src = this.activeSource;
    const gain = this.activeTrackGain;
    this.activeSource = null;
    this.activeTrackGain = null;
    this.activeTrackId = null;
    if (!src) return;
    const ctx = this.ctx;
    if (fade && gain && ctx && ctx.state === 'running') {
      const now = ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(SILENT, gain.gain.value), now);
        gain.gain.linearRampToValueAtTime(SILENT, now + TRACK_FADE_SEC);
        src.stop(now + TRACK_FADE_SEC + 0.03);
      } catch {
        try {
          src.stop();
        } catch {
          /* ignore */
        }
      }
    } else {
      try {
        src.stop();
      } catch {
        /* ignore */
      }
    }
  }
}

export function createSoundEngine(settings?: Partial<SoundSettings>): SoundEngine {
  return new SoundEngine(settings);
}
