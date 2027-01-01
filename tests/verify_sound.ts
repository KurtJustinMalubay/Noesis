import assert from "node:assert/strict";

const storage = new Map<string, string>();
const mockWindow = {
  localStorage: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value);
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
  },
  dispatchEvent: () => true,
};
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: mockWindow,
});

const {
  clampSoundVolume,
  getActiveSoundPack,
  getEffectiveCueVolume,
  getSoundVolume,
  isSoundEnabled,
  previewSoundPack,
  resetSoundCooldowns,
  setActiveSoundPack,
  setSoundEnabled,
  setSoundVolume,
  shouldPlayCue,
} = await import("../src/lib/sound.ts");
const { setSpeechActive } = await import("../src/utils/speechState.ts");

// 1. Volume defaults, clamping, and persistence
assert.equal(getSoundVolume(), 0.7);
assert.equal(clampSoundVolume(-1), 0);
assert.equal(clampSoundVolume(2), 1);
assert.equal(clampSoundVolume(Number.NaN), 0.7);
setSoundVolume(0.45);
assert.equal(getSoundVolume(), 0.45);
setSoundVolume(1.5);
assert.equal(getSoundVolume(), 1);
setSoundVolume(0.8);
assert.equal(getSoundVolume(), 0.8);

// 2. Pack persistence and preview non-mutation
assert.equal(getActiveSoundPack(), "default");
setActiveSoundPack("felt_piano");
assert.equal(getActiveSoundPack(), "felt_piano");
previewSoundPack("mechanical");
assert.equal(
  getActiveSoundPack(),
  "felt_piano",
  "previewSoundPack must not overwrite persisted active sound pack"
);

// 3. Mute and Calm Mode gating
setSoundEnabled(false);
assert.equal(isSoundEnabled(), false);
assert.equal(shouldPlayCue("tap", 1000), false);
setSoundEnabled(true);
assert.equal(isSoundEnabled(), true);

storage.set("noesis.calmMode", "true");
assert.equal(shouldPlayCue("complete", 2000), false);
storage.set("noesis.calmMode", "false");

// 4. Zero volume mutes cues
setSoundVolume(0);
assert.equal(shouldPlayCue("correct", 3000), false);
setSoundVolume(0.75);

// 5. Cooldown throttling
resetSoundCooldowns();
assert.equal(shouldPlayCue("tap", 10_000), true);
assert.equal(shouldPlayCue("tap", 10_020), false, "rapid tap within 55ms should throttle");
assert.equal(shouldPlayCue("tap", 10_060), true, "tap after cooldown should play");
assert.equal(shouldPlayCue("complete", 10_100), true);
assert.equal(shouldPlayCue("complete", 10_250), false, "complete within 250ms should throttle");
assert.equal(shouldPlayCue("complete", 10_400), true);

// 6. TTS awareness: suppress UI ticks, duck milestone chimes
resetSoundCooldowns();
setSpeechActive(true);
assert.equal(shouldPlayCue("tap", 20_000), false);
assert.equal(shouldPlayCue("page", 20_000), false);
assert.equal(shouldPlayCue("blocked", 20_000), false);
assert.equal(shouldPlayCue("complete", 20_000), true);
assert.ok(
  getEffectiveCueVolume(false) < getSoundVolume(),
  "milestone cues should duck while TTS is active"
);
assert.equal(getEffectiveCueVolume(true), getSoundVolume());
setSpeechActive(false);
assert.equal(getEffectiveCueVolume(false), getSoundVolume());

console.log("✓ Sound engine gating, volume, cooldown, and TTS ducking tests passed!");
