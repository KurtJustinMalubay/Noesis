import {
  getNativeFullscreen,
  setNativeFullscreen,
  toggleNativeFullscreen,
} from "../src/utils/windowControls.ts";

let nativeInvokes = 0;
Object.defineProperty(globalThis, "isTauri", {
  configurable: true,
  value: true,
});
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { userAgent: "Mozilla/5.0 (Android 15; Mobile)" },
});
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    __TAURI_INTERNALS__: {
      invoke: async () => {
        nativeInvokes += 1;
        throw new Error("Plugin window not initialized");
      },
    },
  },
});

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

assert(await getNativeFullscreen(), "Android uses its full-screen app layout");
assert(await setNativeFullscreen(false), "Android remains full-screen");
assert(await toggleNativeFullscreen(), "Android fullscreen toggles are ignored");
assert(nativeInvokes === 0, "Android never invokes the desktop window plugin");

console.log("✓ Android avoids unsupported desktop window plugin calls!");
