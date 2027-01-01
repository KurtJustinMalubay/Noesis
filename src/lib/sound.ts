import { isCalmModeEnabled } from "./calmMode.ts";
import type { SoundPackId } from "./atelierCatalog.ts";
import { isSpeechActive } from "../utils/speechState.ts";

const SOUND_STORAGE_KEY = "noesis.soundEffects";
const SOUND_PACK_STORAGE_KEY = "noesis.soundPack";
const SOUND_VOLUME_STORAGE_KEY = "noesis.soundVolume";

const DEFAULT_SOUND_VOLUME = 0.7;
const TTS_DUCK_MULTIPLIER = 0.22;
const MAX_ACTIVE_VOICES = 8;

type CueName =
  | "tap"
  | "page"
  | "blocked"
  | "correct"
  | "combo"
  | "miss"
  | "unlock"
  | "quest"
  | "complete"
  | "ready";

const CUE_COOLDOWNS_MS: Record<CueName, number> = {
  tap: 55,
  page: 65,
  blocked: 90,
  correct: 100,
  combo: 100,
  miss: 100,
  unlock: 120,
  quest: 250,
  complete: 250,
  ready: 300,
};

const SUPPRESSED_DURING_TTS: ReadonlySet<CueName> = new Set([
  "tap",
  "page",
  "blocked",
]);

let sharedCtx: AudioContext | null = null;
let masterGainNode: GainNode | null = null;
let limiterNode: DynamicsCompressorNode | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;
let activeVoices = 0;
const lastCuePlayedAt = new Map<CueName, number>();

export function clampSoundVolume(volume: number): number {
  if (!Number.isFinite(volume)) return DEFAULT_SOUND_VOLUME;
  return Math.max(0, Math.min(1, volume));
}

export function getSoundVolume(): number {
  if (typeof window === "undefined") return DEFAULT_SOUND_VOLUME;
  try {
    const raw = window.localStorage.getItem(SOUND_VOLUME_STORAGE_KEY);
    if (raw === null) return DEFAULT_SOUND_VOLUME;
    return clampSoundVolume(Number(raw));
  } catch {
    return DEFAULT_SOUND_VOLUME;
  }
}

export function setSoundVolume(volume: number): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SOUND_VOLUME_STORAGE_KEY,
      clampSoundVolume(volume).toFixed(2)
    );
  } catch {
    // ignore storage errors
  }
}

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // ignore storage errors
  }
}

export function getActiveSoundPack(): SoundPackId {
  if (typeof window === "undefined") return "default";
  try {
    const raw = window.localStorage.getItem(SOUND_PACK_STORAGE_KEY);
    if (
      raw === "woodblock" ||
      raw === "felt_piano" ||
      raw === "mechanical" ||
      raw === "default"
    ) {
      return raw;
    }
    return "default";
  } catch {
    return "default";
  }
}

export function setActiveSoundPack(pack: SoundPackId): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOUND_PACK_STORAGE_KEY, pack);
  } catch {
    // ignore storage errors
  }
}

export function shouldPlayCue(
  cue: CueName,
  nowMs = Date.now(),
  options: { bypassCooldown?: boolean; bypassTts?: boolean } = {}
): boolean {
  if (!isSoundEnabled() || isCalmModeEnabled()) return false;
  if (getSoundVolume() <= 0) return false;
  if (!options.bypassTts && SUPPRESSED_DURING_TTS.has(cue) && isSpeechActive()) {
    return false;
  }
  if (!options.bypassCooldown) {
    const prev = lastCuePlayedAt.get(cue) ?? -Infinity;
    if (nowMs - prev < CUE_COOLDOWNS_MS[cue]) return false;
  }
  lastCuePlayedAt.set(cue, nowMs);
  return true;
}

export function resetSoundCooldowns(): void {
  lastCuePlayedAt.clear();
}

export function getEffectiveCueVolume(
  bypassTts = false
): number {
  const base = getSoundVolume();
  if (!bypassTts && isSpeechActive()) return base * TTS_DUCK_MULTIPLIER;
  return base;
}

interface AudioBus {
  ctx: AudioContext;
  output: GainNode;
}

function getAudioBus(
  cue: CueName,
  options: { bypassCooldown?: boolean; bypassTts?: boolean } = {}
): AudioBus | null {
  if (typeof window === "undefined") return null;
  if (!shouldPlayCue(cue, Date.now(), options)) return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!sharedCtx) {
      sharedCtx = new AudioCtx();
      masterGainNode = sharedCtx.createGain();
      limiterNode = sharedCtx.createDynamicsCompressor();
      limiterNode.threshold.setValueAtTime(-10, sharedCtx.currentTime);
      limiterNode.knee.setValueAtTime(12, sharedCtx.currentTime);
      limiterNode.ratio.setValueAtTime(6, sharedCtx.currentTime);
      limiterNode.attack.setValueAtTime(0.003, sharedCtx.currentTime);
      limiterNode.release.setValueAtTime(0.12, sharedCtx.currentTime);
      masterGainNode.connect(limiterNode);
      limiterNode.connect(sharedCtx.destination);
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    if (!masterGainNode) return null;
    masterGainNode.gain.setTargetAtTime(
      getEffectiveCueVolume(Boolean(options.bypassTts)),
      sharedCtx.currentTime,
      0.008
    );
    return { ctx: sharedCtx, output: masterGainNode };
  } catch {
    return null;
  }
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    // Gentle pink-tinted smoothing for warmer paper/wood/felt transients.
    last = (last + 0.28 * white) / 1.28;
    data[i] = last * 2.1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

function jitter(cents = 18): number {
  return 2 ** (((Math.random() * 2 - 1) * cents) / 1200);
}

function trackVoice(durationSec: number): boolean {
  if (activeVoices >= MAX_ACTIVE_VOICES) return false;
  activeVoices += 1;
  setTimeout(
    () => {
      activeVoices = Math.max(0, activeVoices - 1);
    },
    Math.ceil((durationSec + 0.05) * 1000)
  );
  return true;
}

function playFilteredTone(
  bus: AudioBus,
  opts: {
    freq: number;
    endFreq?: number;
    glideSec?: number;
    startOffsetSec?: number;
    durationSec: number;
    gain: number;
    type?: OscillatorType;
    filterFreq?: number;
    filterEndFreq?: number;
    filterQ?: number;
    attackSec?: number;
  }
): void {
  if (!trackVoice(opts.durationSec + (opts.startOffsetSec ?? 0))) return;
  const { ctx, output } = bus;
  const start = ctx.currentTime + (opts.startOffsetSec ?? 0);
  const attack =
    opts.attackSec ?? Math.min(0.012, Math.max(0.003, opts.durationSec * 0.12));

  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();

  osc.type = opts.type ?? "sine";
  osc.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, opts.endFreq),
      start + (opts.glideSec ?? Math.min(0.03, opts.durationSec * 0.5))
    );
  }

  filter.type = "lowpass";
  filter.Q.setValueAtTime(opts.filterQ ?? 0.7, start);
  const fStart = opts.filterFreq ?? 2600;
  filter.frequency.setValueAtTime(fStart, start);
  if (opts.filterEndFreq && opts.filterEndFreq !== fStart) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(80, opts.filterEndFreq),
      start + opts.durationSec
    );
  }

  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), start + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + opts.durationSec);

  osc.connect(filter);
  filter.connect(gain);
  gain.connect(output);

  osc.start(start);
  osc.stop(start + opts.durationSec + 0.03);
}

function playNoiseBurst(
  bus: AudioBus,
  opts: {
    startOffsetSec?: number;
    durationSec: number;
    gain: number;
    filterType?: BiquadFilterType;
    freq: number;
    endFreq?: number;
    q?: number;
  }
): void {
  if (!trackVoice(opts.durationSec + (opts.startOffsetSec ?? 0))) return;
  const { ctx, output } = bus;
  const start = ctx.currentTime + (opts.startOffsetSec ?? 0);
  const source = ctx.createBufferSource();
  source.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = opts.filterType ?? "bandpass";
  filter.Q.setValueAtTime(opts.q ?? 2.2, start);
  filter.frequency.setValueAtTime(opts.freq, start);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(80, opts.endFreq),
      start + opts.durationSec
    );
  }

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.gain), start + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + opts.durationSec);

  source.connect(filter);
  filter.connect(gain);
  gain.connect(output);

  const maxOffset = Math.max(0, source.buffer.duration - opts.durationSec - 0.01);
  source.start(start, Math.random() * maxOffset, opts.durationSec + 0.02);
}

function playPackNote(
  bus: AudioBus,
  pack: SoundPackId,
  baseFreq: number,
  startOffsetSec: number,
  durationSec: number,
  gainPeak: number,
  options: { jitterCents?: number; bell?: boolean } = {}
): void {
  const detune = options.jitterCents ? jitter(options.jitterCents) : 1;
  const f = baseFreq * detune;

  if (pack === "woodblock") {
    playFilteredTone(bus, {
      freq: f * 1.18,
      endFreq: f,
      glideSec: 0.014,
      startOffsetSec,
      durationSec: Math.min(durationSec, 0.24),
      gain: gainPeak,
      type: "triangle",
      filterFreq: f * 2.8,
      filterEndFreq: f * 1.2,
      filterQ: 1.8,
      attackSec: 0.003,
    });
    playNoiseBurst(bus, {
      startOffsetSec,
      durationSec: 0.014,
      gain: gainPeak * 0.42,
      freq: f * 1.45,
      q: 3.4,
    });
    return;
  }

  if (pack === "felt_piano") {
    const pf = f * 0.75;
    playFilteredTone(bus, {
      freq: pf,
      startOffsetSec,
      durationSec: durationSec * 1.35,
      gain: gainPeak * 0.85,
      type: "sine",
      filterFreq: 1800,
      filterEndFreq: 480,
      attackSec: 0.008,
    });
    playFilteredTone(bus, {
      freq: pf * 2,
      startOffsetSec,
      durationSec: durationSec * 0.9,
      gain: gainPeak * 0.22,
      type: "sine",
      filterFreq: 1500,
      filterEndFreq: 420,
      attackSec: 0.01,
    });
    playFilteredTone(bus, {
      freq: pf * 3,
      startOffsetSec,
      durationSec: durationSec * 0.5,
      gain: gainPeak * 0.07,
      type: "sine",
      filterFreq: 1200,
      filterEndFreq: 380,
      attackSec: 0.008,
    });
    playNoiseBurst(bus, {
      startOffsetSec,
      durationSec: 0.018,
      gain: gainPeak * 0.16,
      filterType: "lowpass",
      freq: 220,
      q: 0.8,
    });
    return;
  }

  if (pack === "mechanical") {
    if (options.bell) {
      playFilteredTone(bus, {
        freq: f * 1.25,
        startOffsetSec,
        durationSec: durationSec * 1.4,
        gain: gainPeak * 0.65,
        type: "sine",
        filterFreq: 3600,
        filterEndFreq: 1200,
        attackSec: 0.003,
      });
      playFilteredTone(bus, {
        freq: f * 1.25 * 2.756,
        startOffsetSec,
        durationSec: durationSec * 0.55,
        gain: gainPeak * 0.2,
        type: "sine",
        filterFreq: 4000,
        filterEndFreq: 1600,
        attackSec: 0.002,
      });
      return;
    }
    // Crisp keycap transient + damped bottom-out thock (no harsh square wave).
    playNoiseBurst(bus, {
      startOffsetSec,
      durationSec: 0.009,
      gain: gainPeak * 0.72,
      filterType: "bandpass",
      freq: 3100 * jitter(45),
      q: 2.8,
    });
    playFilteredTone(bus, {
      freq: 240 * detune,
      endFreq: 112 * detune,
      glideSec: 0.024,
      startOffsetSec: startOffsetSec + 0.006,
      durationSec: 0.042,
      gain: gainPeak * 0.55,
      type: "sine",
      filterFreq: 680,
      attackSec: 0.002,
    });
    return;
  }

  // Default: "Archival Studio" — warm marimba/kalimba tone.
  playFilteredTone(bus, {
    freq: f,
    startOffsetSec,
    durationSec,
    gain: gainPeak * 0.9,
    type: "sine",
    filterFreq: 2200,
    filterEndFreq: 900,
    attackSec: 0.005,
  });
  playFilteredTone(bus, {
    freq: f * 2,
    startOffsetSec,
    durationSec: durationSec * 0.55,
    gain: gainPeak * 0.16,
    type: "triangle",
    filterFreq: 2000,
    filterEndFreq: 800,
    attackSec: 0.004,
  });
  playNoiseBurst(bus, {
    startOffsetSec,
    durationSec: 0.01,
    gain: gainPeak * 0.14,
    filterType: "lowpass",
    freq: 900,
    q: 0.9,
  });
}

/** Soft tactile tick for card reveals, toggles, and focus sprint actions. */
export function playTapCue(): void {
  const bus = getAudioBus("tap");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, pack === "woodblock" ? 540 : 620, 0, 0.055, 0.09, {
    jitterCents: 30,
  });
}

/** Whisper-quiet filtered paper brush for lesson page turns. */
export function playPageTurnCue(): void {
  const bus = getAudioBus("page");
  if (!bus) return;
  const pack = getActiveSoundPack();
  if (pack === "mechanical") {
    playPackNote(bus, pack, 520, 0, 0.04, 0.065, { jitterCents: 25 });
    return;
  }
  playNoiseBurst(bus, {
    durationSec: 0.048,
    gain: 0.045,
    filterType: "bandpass",
    freq: 1400 * jitter(50),
    endFreq: 880,
    q: 1.4,
  });
  playFilteredTone(bus, {
    freq: (pack === "felt_piano" ? 290 : 380) * jitter(24),
    endFreq: 240,
    glideSec: 0.032,
    durationSec: 0.042,
    gain: 0.025,
    type: "sine",
    filterFreq: 900,
  });
}

/** Quiet double muted low thud when clicking a locked prerequisite node. */
export function playBlockedCue(): void {
  const bus = getAudioBus("blocked");
  if (!bus) return;
  playFilteredTone(bus, {
    freq: 145 * jitter(15),
    endFreq: 108,
    glideSec: 0.05,
    durationSec: 0.07,
    gain: 0.065,
    type: "triangle",
    filterFreq: 380,
  });
  playFilteredTone(bus, {
    freq: 125 * jitter(15),
    endFreq: 96,
    glideSec: 0.05,
    startOffsetSec: 0.075,
    durationSec: 0.08,
    gain: 0.055,
    type: "triangle",
    filterFreq: 340,
  });
}

/** Warm ascending two-note interval for a correct answer. */
export function playCorrectCue(): void {
  const bus = getAudioBus("correct");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, 523.25, 0, 0.16, 0.1, {
    jitterCents: 12,
    bell: true,
  });
  playPackNote(bus, pack, 659.25, 0.06, 0.21, 0.095, {
    jitterCents: 12,
    bell: true,
  });
}

const PENTATONIC_SCALE = [
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0, // A5
  1046.5, // C6
];

/** Ascending harmonic triad for quiz Flow combos with capped pentatonic lift. */
export function playComboCue(streakOrDeep: number | boolean = false): void {
  const bus = getAudioBus("combo");
  if (!bus) return;
  const pack = getActiveSoundPack();
  const deep =
    typeof streakOrDeep === "boolean" ? streakOrDeep : streakOrDeep >= 5;
  const step =
    typeof streakOrDeep === "number"
      ? Math.max(0, Math.min(3, Math.floor(streakOrDeep) - 3))
      : deep
        ? 2
        : 0;
  const root = PENTATONIC_SCALE[step] ?? 523.25;
  const third = PENTATONIC_SCALE[Math.min(PENTATONIC_SCALE.length - 1, step + 2)] ?? 659.25;
  const fifth = (PENTATONIC_SCALE[Math.min(PENTATONIC_SCALE.length - 1, step + 3)] ?? 783.99);

  playPackNote(bus, pack, root, 0, 0.15, 0.088, { bell: true });
  playPackNote(bus, pack, third, 0.055, 0.18, 0.096, { bell: true });
  playPackNote(bus, pack, fifth, 0.11, 0.26, 0.105, { bell: true });
  if (deep) {
    playPackNote(bus, pack, root * 2, 0.17, 0.34, 0.1, { bell: true });
  }
}

/** Soft low muted thud for an incorrect answer (never harsh). */
export function playMissCue(): void {
  const bus = getAudioBus("miss");
  if (!bus) return;
  const pack = getActiveSoundPack();
  const startFreq = pack === "felt_piano" ? 196 : 220;
  playFilteredTone(bus, {
    freq: startFreq * jitter(16),
    endFreq: startFreq * 0.84,
    glideSec: 0.09,
    durationSec: 0.15,
    gain: pack === "felt_piano" ? 0.065 : 0.08,
    type: "triangle",
    filterFreq: 520,
    filterEndFreq: 260,
    attackSec: 0.008,
  });
}

/** Subtle ascending chime when downstream DAG concepts unlock. */
export function playUnlockCue(): void {
  const bus = getAudioBus("unlock");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, 587.33, 0.12, 0.18, 0.075, { bell: true });
  playPackNote(bus, pack, 880.0, 0.2, 0.28, 0.082, { bell: true });
}

/** Clean archival bell dyad for completing a daily quest or stamp. */
export function playQuestCompleteCue(): void {
  const bus = getAudioBus("quest");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, 659.25, 0, 0.22, 0.095, { bell: true });
  playPackNote(bus, pack, 987.77, 0.065, 0.3, 0.09, { bell: true });
}

/** Warm major-9th arpeggio when completing a node, quiz, sprint, or deck. */
export function playCompleteCue(): void {
  const bus = getAudioBus("complete");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, 523.25, 0, 0.24, 0.09, { bell: true });
  playPackNote(bus, pack, 659.25, 0.07, 0.26, 0.092, { bell: true });
  playPackNote(bus, pack, 783.99, 0.14, 0.3, 0.1, { bell: true });
  playPackNote(bus, pack, 1174.66, 0.21, 0.44, 0.105, { bell: true });
}

/** Gentle single warm bell when a long (>3s) AI generation finishes. */
export function playReadyCue(): void {
  const bus = getAudioBus("ready");
  if (!bus) return;
  const pack = getActiveSoundPack();
  playPackNote(bus, pack, 659.25, 0, 0.34, 0.085, { bell: true });
}

/** Preview a sound pack without mutating the persisted active pack. */
export function previewSoundPack(pack: SoundPackId): void {
  const bus = getAudioBus("combo", { bypassCooldown: true, bypassTts: true });
  if (!bus) return;
  playPackNote(bus, pack, pack === "woodblock" ? 540 : 620, 0, 0.055, 0.085);
  playPackNote(bus, pack, 523.25, 0.09, 0.16, 0.09, { bell: true });
  playPackNote(bus, pack, 659.25, 0.15, 0.2, 0.095, { bell: true });
  playPackNote(bus, pack, 783.99, 0.21, 0.28, 0.1, { bell: true });
}
