import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SoundEngine, analyzeLoopMetadata } from '../../audio/soundEngine';

class FakeAudioParam {
  value = 0;
  calls: string[] = [];
  setValueAtTime(v: number, _t: number) {
    this.value = v;
    this.calls.push(`set:${v}`);
    return this;
  }
  linearRampToValueAtTime(v: number, _t: number) {
    this.value = v;
    this.calls.push(`ramp:${v}`);
    return this;
  }
  exponentialRampToValueAtTime(v: number, _t: number) {
    this.value = v;
    this.calls.push(`exp:${v}`);
    return this;
  }
  cancelScheduledValues(_t: number) {
    this.calls.push('cancel');
    return this;
  }
  cancelAndHoldAtTime(_t: number) {
    this.calls.push('hold');
    return this;
  }
}

class FakeGainNode {
  gain = new FakeAudioParam();
  disconnected = false;
  connect(_dest: unknown) {
    return _dest;
  }
  disconnect() {
    this.disconnected = true;
  }
}

class FakeBufferSource {
  buffer: AudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  startedAt: number | null = null;
  startOffset: number | null = null;
  stoppedAt: number | null = null;
  disconnected = false;
  onended: (() => void) | null = null;
  connect(_dest: unknown) {
    return _dest;
  }
  disconnect() {
    this.disconnected = true;
  }
  start(when = 0, offset = 0) {
    this.startedAt = when;
    this.startOffset = offset;
  }
  stop(when = 0) {
    this.stoppedAt = when;
  }
  triggerEnded() {
    this.onended?.();
  }
}

function makeFakeAudioBuffer(
  durationSec: number,
  sampleRate: number,
  fill: (sec: number) => number,
): AudioBuffer {
  const length = Math.floor(durationSec * sampleRate);
  const data = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    data[i] = fill(i / sampleRate);
  }
  return {
    duration: durationSec,
    length,
    numberOfChannels: 1,
    sampleRate,
    getChannelData: () => data,
    copyFromChannel: () => undefined,
    copyToChannel: () => undefined,
  } as unknown as AudioBuffer;
}

class FakeAudioContext {
  state: AudioContextState | 'interrupted' = 'running';
  currentTime = 0;
  sampleRate = 1000;
  destination = {};
  sources: FakeBufferSource[] = [];
  gains: FakeGainNode[] = [];
  private listeners = new Map<string, Set<() => void>>();
  decodeResult: AudioBuffer;

  constructor(buf: AudioBuffer) {
    this.decodeResult = buf;
  }

  addEventListener(type: string, fn: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }

  removeEventListener(type: string, fn: () => void) {
    this.listeners.get(type)?.delete(fn);
  }

  emitStateChange(next: AudioContextState | 'interrupted') {
    this.state = next;
    for (const fn of this.listeners.get('statechange') ?? []) fn();
  }

  createDynamicsCompressor() {
    return {
      threshold: { value: 0 },
      ratio: { value: 0 },
      knee: { value: 0 },
      attack: { value: 0 },
      release: { value: 0 },
      connect: () => undefined,
    };
  }

  createGain() {
    const g = new FakeGainNode();
    this.gains.push(g);
    return g;
  }

  createBuffer(channels: number, length: number, sampleRate: number) {
    const data = new Float32Array(length);
    return {
      duration: length / sampleRate,
      length,
      numberOfChannels: channels,
      sampleRate,
      getChannelData: () => data,
    };
  }

  createBufferSource() {
    const src = new FakeBufferSource();
    this.sources.push(src);
    return src;
  }

  async decodeAudioData(_arr: ArrayBuffer) {
    return this.decodeResult;
  }

  async resume() {
    this.emitStateChange('running');
  }

  async suspend() {
    this.emitStateChange('suspended');
  }

  async close() {
    this.emitStateChange('closed');
  }
}

describe('analyzeLoopMetadata', () => {
  it('trims leading dead silence and enables crossfade for fade-out tails', () => {
    const buf = makeFakeAudioBuffer(20, 1000, (t) => {
      if (t < 0.6) return 0; // silent intro like synthwave.mp3
      if (t > 18.2) return 0.05 * Math.max(0, (20 - t) / 1.8); // fade-out tail
      return 0.35;
    });
    const meta = analyzeLoopMetadata(buf);
    expect(meta.loopStart).toBeGreaterThanOrEqual(0.45);
    expect(meta.loopStart).toBeLessThanOrEqual(0.65);
    expect(meta.loopEnd).toBeGreaterThan(18);
    expect(meta.needsCrossfade).toBe(true);
    expect(meta.crossfadeSec).toBeGreaterThan(0);
  });

  it('keeps constant-energy native loops at needsCrossfade = false', () => {
    const buf = makeFakeAudioBuffer(20, 1000, () => 0.3);
    const meta = analyzeLoopMetadata(buf);
    expect(meta.loopStart).toBe(0);
    expect(meta.loopEnd).toBeCloseTo(20, 2);
    expect(meta.needsCrossfade).toBe(false);
  });
});

describe('SoundEngine endless music loop resilience', () => {
  let fakeCtx: FakeAudioContext;
  let origWindow: typeof globalThis.window | undefined;
  let origDocument: typeof globalThis.document | undefined;
  let origFetch: typeof globalThis.fetch | undefined;

  const flushMicrotasks = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    origWindow = globalThis.window;
    origDocument = globalThis.document;
    origFetch = globalThis.fetch;

    const steadyBuf = makeFakeAudioBuffer(20, 1000, () => 0.3);
    fakeCtx = new FakeAudioContext(steadyBuf);

    const winListeners = new Map<string, Set<EventListener>>();
    (globalThis as unknown as { window: unknown }).window = {
      AudioContext: function () {
        return fakeCtx;
      },
      addEventListener: (t: string, fn: EventListener) => {
        if (!winListeners.has(t)) winListeners.set(t, new Set());
        winListeners.get(t)!.add(fn);
      },
      removeEventListener: (t: string, fn: EventListener) => {
        winListeners.get(t)?.delete(fn);
      },
    };
    (globalThis as unknown as { document: unknown }).document = {
      visibilityState: 'visible',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.useRealTimers();
    if (origWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window: unknown }).window = origWindow;
    }
    if (origDocument === undefined) {
      delete (globalThis as unknown as { document?: unknown }).document;
    } else {
      (globalThis as unknown as { document: unknown }).document = origDocument;
    }
    if (origFetch === undefined) {
      delete (globalThis as unknown as { fetch?: unknown }).fetch;
    } else {
      globalThis.fetch = origFetch;
    }
  });

  it('arms loop = true and ignores redundant unlock() taps without thrashing musicBus gain', async () => {
    const engine = new SoundEngine();
    engine.unlock();
    engine.startMusic();
    await flushMicrotasks();

    // Index 0 is the 1-sample iOS silent unlock source; index 1 is the music source.
    const musicSources = fakeCtx.sources.filter((s) => s.loop);
    expect(musicSources).toHaveLength(1);
    expect(musicSources[0].loop).toBe(true);

    // musicBus is gains[2] (0=master, 1=sfxBus, 2=musicBus)
    const musicBus = fakeCtx.gains[2];
    const callsBefore = musicBus.gain.calls.length;

    // Simulate 20 rapid taps during gameplay calling unlock().
    for (let i = 0; i < 20; i++) engine.unlock();
    await flushMicrotasks();

    expect(musicBus.gain.calls.length).toBe(callsBefore);
    expect(fakeCtx.sources.filter((s) => s.loop)).toHaveLength(1);
    engine.dispose();
  });

  it('automatically restarts playback if an active looping source fires onended unexpectedly', async () => {
    const engine = new SoundEngine();
    engine.unlock();
    engine.startMusic();
    await flushMicrotasks();

    const first = fakeCtx.sources.filter((s) => s.loop)[0];
    expect(first).toBeDefined();

    // Simulate Safari/Bluetooth unexpectedly ending the buffer source.
    first.triggerEnded();
    expect(first.disconnected).toBe(true);

    await vi.advanceTimersByTimeAsync(100);
    await flushMicrotasks();

    const loopingSources = fakeCtx.sources.filter((s) => s.loop);
    expect(loopingSources).toHaveLength(2);
    expect(loopingSources[1].loop).toBe(true);
    engine.dispose();
  });

  it('rebuilds the music source after iOS Safari AudioContext interrupted -> running transition', async () => {
    const engine = new SoundEngine();
    engine.unlock();
    engine.startMusic();
    await flushMicrotasks();

    expect(fakeCtx.sources.filter((s) => s.loop)).toHaveLength(1);

    // Simulate iOS notification / lock interruption, then recovery.
    fakeCtx.emitStateChange('interrupted');
    fakeCtx.emitStateChange('running');
    await flushMicrotasks();

    const loopingSources = fakeCtx.sources.filter((s) => s.loop);
    expect(loopingSources).toHaveLength(2);
    expect(loopingSources[0].stoppedAt).not.toBeNull();
    expect(loopingSources[1].loop).toBe(true);
    engine.dispose();
  });

  it('performs seamless overlap crossfade near loopEnd on tracks with a fade-out tail', async () => {
    const fadedBuf = makeFakeAudioBuffer(20, 1000, (t) => {
      if (t < 0.5) return 0;
      if (t > 18.2) return 0.04 * Math.max(0, (20 - t) / 1.8);
      return 0.35;
    });
    fakeCtx.decodeResult = fadedBuf;

    const engine = new SoundEngine();
    engine.unlock();
    engine.setMusicTrack('synthwave');
    engine.startMusic();
    await flushMicrotasks();

    const first = fakeCtx.sources.filter((s) => s.loop)[0];
    expect(first.loop).toBe(true);
    expect(first.loopStart).toBeGreaterThan(0.3);
    expect(first.startOffset).toBe(first.loopStart);

    // Advance AudioContext clock + timers into the crossfade window near loopEnd.
    const loopDur = first.loopEnd - first.loopStart;
    fakeCtx.currentTime = loopDur - 1.5;
    await vi.advanceTimersByTimeAsync(Math.ceil((loopDur - 1.5) * 1000));
    await flushMicrotasks();

    const loopingSources = fakeCtx.sources.filter((s) => s.loop);
    expect(loopingSources.length).toBeGreaterThanOrEqual(2);
    expect(loopingSources[0].stoppedAt).not.toBeNull();
    expect(loopingSources[1].loop).toBe(true);
    engine.dispose();
  });

  it('retries automatically after a transient track fetch error', async () => {
    let attempts = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    }) as unknown as typeof fetch;

    const engine = new SoundEngine();
    engine.unlock();
    engine.startMusic();
    await flushMicrotasks();

    expect(fakeCtx.sources.filter((s) => s.loop)).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1600);
    await flushMicrotasks();

    expect(attempts).toBe(2);
    expect(fakeCtx.sources.filter((s) => s.loop)).toHaveLength(1);
    engine.dispose();
  });
});
