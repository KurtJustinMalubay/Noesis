# Testing and release

## Local checks

Run from the repo root (`package.json` is the source of truth for scripts).

```powershell
npm run build
npm test
```

Useful targeted commands:

```powershell
# Single verify script
node --experimental-strip-types tests/verify_debounce.ts

# Named script (when defined in package.json)
npm run test:canvas-camera

# Rust tests only
cargo test --manifest-path src-tauri/Cargo.toml

# Rust formatting/lint (also used before release-quality changes)
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

## What `npm test` covers

`npm test` is a chained command in `package.json`. It currently runs:

- Selected `tests/verify_*.ts` scripts via `node --experimental-strip-types ...`
- `cargo test --manifest-path src-tauri/Cargo.toml`

It does **not** automatically run every `tests/verify_*.ts` file in the folder. Some tests also have named `npm run test:*` scripts (for example `test:excalidraw`, `test:canvas-camera`, `test:lesson-pages`). Check `package.json` for the current list.

## Test layout and conventions

- JS/TS verification scripts: `tests/verify_*.ts`
- Rust unit/integration tests: under `src-tauri/src/` (run by Cargo)

Typical verify script pattern:

```ts
import { setTimeout as wait } from "node:timers/promises";
import { someFn } from "../src/...";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

async function run(): Promise<void> {
  // arrange / act / assert
  assert(true, "example");
  console.log("ok");
}

run().catch((error) => {
  console.error("verify_*.ts failed:", error);
  process.exitCode = 1;
});
```

Guidelines:

- Keep tests deterministic (no real network, no real credentials).
- Prefer testing pure logic (`src/utils`, `src/engine`, reducers/helpers) directly.
- Use descriptive assertion messages; failures should point at the broken behavior.
- Use relative imports into `../src/...` as existing tests do.

## Adding a verify script

1. Create `tests/verify_<area>.ts`.
2. Run it directly: `node --experimental-strip-types tests/verify_<area>.ts`.
3. Add a named script in `package.json` if useful (e.g. `"test:<area>": "node --experimental-strip-types tests/verify_<area>.ts"`).
4. Add it to the `test` chain in `package.json` when the check should run by default for everyone/CI-local workflows.
5. If the test is intentionally standalone, document when to run it (README or PR notes) so it does not get forgotten.

## Build and packaging notes

- Frontend production build: `npm run build` (`tsc && vite build`).
- Desktop dev app: `npm run tauri dev`.
- Android debug build (from README): `npx tauri android build --debug --target aarch64 armv7 --apk --split-per-abi --ci`.

The Tauri Rust build cache is reused between dev runs; `npm run tauri clean` clears it.

## Release workflows

GitHub workflows live in `.github/workflows/`:

- `release.yml` �?" Windows release pipeline triggered by tags matching `v*.*.*`.
  - Builds signed MSI/NSIS installers (x64 + ARM64) when the tag is not an `*-msix`-only tag.
  - Builds Microsoft Store MSIX packages for x64/ARM64 and bundles/submits assets.
  - Publishes GitHub release assets; generates `latest.json` updater manifest for regular (non-`-msix`) releases.
  - Requires `TAURI_SIGNING_PRIVATE_KEY` (and optional `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) secrets for updater signing.
- `android-release.yml` �?" Android release workflow (see the workflow file for its trigger/artifacts).

Versioning/release details are also documented in [`../../README.md`](../../README.md), including:

- tag/version matching (`v*.*.*` must match `src-tauri/tauri.conf.json` version)
- updater/signing behavior and Windows Smart App Control notes
- MSIX/MSIX-only (`v<major>.<minor>.<patch>-msix`) release behavior
- Android package/build notes

## Release checklist (practical)

- [ ] App version bumped where required (at minimum `package.json` / `src-tauri/tauri.conf.json` as applicable for the release)
- [ ] `npm run build` passes
- [ ] `npm test` passes (and any relevant standalone `test:*` scripts)
- [ ] Release notes/changelog text prepared (GitHub release notes are generated; add important manual notes when needed)
- [ ] Tag format matches the intended workflow (`v*.*.*` or `v*.*.*-msix`)
- [ ] Required signing secrets/credentials are configured in GitHub/environment
