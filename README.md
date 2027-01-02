# Noesis v2.2.2

Noesis is a local-first learning studio for building prerequisite-based
curricula, studying AI-generated lessons, practicing with adaptive assessments,
and reviewing with spaced repetition. Study space data, documents, and their
full-text search index are stored locally in SQLite with FTS5.

## What's new in v2.2.0

- **Scholar's Folio & Atelier:** persistent Ink economy, daily activity heatmap,
  milestones, share cards, focus sprints, streak-stitch forgiveness, daily
  warm-up rituals, exam readiness insights, and unlockable archival themes,
  crests, and sound packs (SQLite schema v22).
- **Calm Mode & study habits:** opt-in Calm Mode to hide XP/streaks/quests while
  preserving spaced repetition, plus daily study reminders and focus sprint
  controls.
- **Grounded web research:** automatic vault-first source merging (`sourceMerger`)
  with cached Rust open-source lookup (Wikipedia, Wikibooks, MDN, arXiv),
  optional BYOK web search (Brave, Tavily, SearXNG), and Gemini Google Search
  grounding fallback (SQLite schema v21).
- **Procedural Web Audio SFX engine:** sculpted low-fatigue DSP acoustics across
  all four Atelier sound packs (`Archival Studio`, `Warm Woodblock`,
  `Soft Felt Piano`, `Fountain & Type`) with master gain and soft limiter, pitch
  jitter, cooldown throttling, Read-Aloud TTS ducking, Settings volume/pack/preview
  controls, and selective UI cues for page turns, locked nodes, concept unlocks,
  and long AI generations.
- **Leaner, more reliable AI pipeline:** compressed system and wrapper prompts
  (~55–80% fewer prompt tokens), raised Gemini system budget to stop silent
  truncation, removed duplicate/triple JSON schema injections, fixed OpenAI
  strict-mode optional fields, dynamic quiz and grading rules per active format,
  deduplicated lesson/quiz/worked-example context, and dead legacy generator cleanup.
- **Lesson viewer & security fixes:** fixed mid-word table column collapse in
  `LessonReader` (`overflow-wrap: break-word` with horizontal scroll), normalized
  full-width `【n†L…】` citation markers to `[n]`, and added `web-search-api-key`
  to the Rust secure credential allowlist.
- **Design system & UI refinement:** updated shared UI primitives, typography,
  themes, Settings, Quiz Arena, Study Path, Calendar, Dashboard, and Tutor
  Drawer layouts.

## Features

- **Dual-mode prerequisite DAG:** Auto-Layout organizes concepts into
  prerequisite layers; Free Place lets you arrange nodes and author concepts
  and dependency edges on an open canvas.
- **Study space tools:** Enable built-in tools in **Settings → Plugins**. The
  first tool is Excalidraw, with locally saved boards scoped to a study space or
  an individual concept. Open a concept's existing board or create an editable
  board from its lesson diagram, with fullscreen drawing that retains app
  navigation and app-matched dark mode.
- **Local Document Vault:** Import PDF, Markdown, and TXT notes, index them
  locally with SQLite FTS5, and search them with debounced filtering.
- **AI lessons and worked examples:** Generate focused lessons with KaTeX
  math and Mermaid diagrams, then append scenario-driven examples using
  diagrams, math, code, trace tables, or analogies. Lesson generation requests
  Markdown directly rather than serializing lesson text inside JSON; legacy
  JSON responses are still accepted.
- **AI tutor and learner profile:** Personalize lessons, quizzes, and tutoring
  to a learner's self-selected level, and ask questions in the context of
  study material.
- **Multi-modal assessments:** Practice with choice, matching, ordering,
  fill-in, open-ended, coding, and diagram questions, with configurable
  difficulty, saved drafts, and mastery progression.
- **SM-2 Review Queue:** Schedule flashcard reviews to reinforce long-term
  recall.
- **Study calendar and speech:** Plan study sessions and reminders, and listen
  to lessons using system voices or optional locally downloaded Kokoro voices
  on desktop. Android uses available system/browser voices.
- **Recoverable Archive:** Move whole study spaces out of Recent or archive
  individual concepts within a study space; restore them later or permanently
  delete them from their archive.
- **Gemini and local AI:** Use Google Gemini or an OpenAI-compatible local
  server such as Ollama, LM Studio, or Foundry Local.
- **Themes and reading controls:** Choose Dark or Light palettes, fonts, and
  lesson depth.

## Data, credentials, and backups

The app presents a versioned Terms of Service and Privacy Notice for acceptance
on first launch; it remains available in **Settings → Terms & Privacy**.
Acceptance is device-specific and is not included in portable backups. Review
the publisher and contact details and obtain jurisdiction-specific legal review
before public distribution.

On Windows, saved AI credentials are migrated to Windows Credential Manager.
On Android, they are stored using Android Keystore-backed encrypted storage.
Noesis verifies credential migration before removing the old local settings
values. If the secure store is unavailable, the old values are kept and AI
requests using them are blocked until they can be saved securely. Secure AI
credential storage is currently supported on Windows and Android.

Use **Settings → Vault & Data → Create backup** to export study data and local
preferences. The archive includes the SQLite database (including extracted
vault text, search data, boards, quizzes, and study progress) and selected
app-local settings. It excludes AI credentials and device-specific Terms &
Privacy acceptance. Original imported file bytes are not retained by Noesis, so
backups contain extracted text rather than the original PDFs. Backup archives
are not encrypted; store them somewhere private. Restore verifies archive and
database integrity, then restarts the app; the previous database is retained
in the app data folder as a recovery copy.

## Technology

React 19, TypeScript, Vite, Tailwind CSS, Tauri 2, Rust, SQLite/FTS5, KaTeX,
Mermaid, and CodeMirror.

## Prerequisites

- Node.js 22.6 or later and npm.
- Rust stable and the platform build tools required by Tauri 2. On Windows,
  this includes the Microsoft C++ Build Tools and WebView2 runtime.
- An AI provider configured in Noesis Settings. Local OpenAI-compatible
  servers can be used without an API key; start the server locally and select
  its base URL and model in Settings.
- OpenCode can be connected as an experimental text-only provider by starting
  `opencode serve` and selecting OpenCode Server in Settings. Fetch available
  models there and select one, or leave the model set to OpenCode's server
  default. Noesis uses OpenCode's default agent (its instructions may influence
  educational answers), denies all session tools, and deletes its temporary
  session after each request. Responses arrive after the session finishes;
  OpenCode does not enforce Noesis's suggested output-token cap.

Windows Smart App Control may warn when launching an unsigned local Tauri
build. Only run builds you created from source you trust; follow your
organization's or Windows' security guidance rather than disabling protection
to bypass a warning.

## Quick start

```powershell
npm install
npm run tauri dev
```

The Rust build cache is retained between Tauri dev runs, so Cargo can reuse
compiled dependencies and rebuild only what changed. To remove the cache
manually, run `npm run tauri clean`; the next Rust build will take longer.

For a UI-only preview in a regular browser, run `npm run dev` and open the
printed local URL. Browser mode uses an in-memory sample dataset and disables
SQLite/Tauri-only features (credentials, file system, native windows); it is
intended for interface work, not real study data. Production builds never
enable the sample dataset.

In the app, open **Settings → AI & Speed** to configure Gemini or a local
OpenAI-compatible endpoint. Local model discovery can populate the model
selector from the configured server.

## Android

Android builds require JDK 17, the Android SDK command-line tools, platform
tools, Android platform/build tools, the NDK, and CMake. Configure
`JAVA_HOME`, `ANDROID_HOME` (or `ANDROID_SDK_ROOT`), and `NDK_HOME`, then build
separate debug APKs for 64-bit and legacy 32-bit ARM phones from the repository
root:

```powershell
npx tauri android build --debug --target aarch64 armv7 --apk --split-per-abi --ci
```

With a phone connected and USB debugging enabled, install the matching APK using
Android SDK platform-tools:

```powershell
# 64-bit ARM
adb install -r src-tauri/gen/android/app/build/outputs/apk/arm64/debug/app-arm64-debug.apk

# 32-bit ARM
adb install -r src-tauri/gen/android/app/build/outputs/apk/arm/debug/app-arm-debug.apk
```

The debug APK is for local testing, not Play Store distribution. The Android
package ID is `com.sashimiprod.noesis`; the minimum Android version is API 24.
The Android Rust library omits DWARF symbols to reduce APK size; native Rust
stepping therefore requires a symbolized build. The desktop mini-agenda and
updater are not available on Android.

For Google Play listing copy, release notes, data-safety answers, screenshots,
and submission checks, use [GOOGLE_PLAY_STORE.md](./GOOGLE_PLAY_STORE.md).

## GitHub Releases and Auto-Updates

Pushing a `v*.*.*` tag that matches the version in `src-tauri/tauri.conf.json`
builds Windows x64 and ARM64 MSI/NSIS installers and publishes a signed
`latest.json` updater manifest. Configure the repository secret
`TAURI_SIGNING_PRIVATE_KEY` with the private key matching the updater public
key in the Tauri config; optionally set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
Keep the private key out of the repository. Tauri updater signatures validate
updates but are not Authenticode publisher signatures, so Windows may still
show Smart App Control or unknown-publisher warnings.
The release workflow uses the generated `.sig` sidecars to create the updater
manifest, then publishes only the installers and `latest.json`; signatures
remain embedded in the manifest rather than appearing as separate downloads.

## Microsoft Store (MSIX)

The same `v*.*.*` release workflow also builds a multi-architecture
`Noesis_<version>.msixbundle` for x64 and ARM64, along with a
`Noesis_<version>_x64_arm64_bundle.msixupload` containing that bundle for
Partner Center submission. The workflow verifies the executable PE architecture
and both package architectures in the bundle before publishing. Both files are
published as separate GitHub release assets and are not included in
`latest.json`. The upload file does not include symbol files, so Partner Center
crash analytics will not have the app's symbols.

An MSIX-only patch can be published with a `v<major>.<minor>.<patch>-msix` tag
(for example, `v1.3.3-msix`). It creates a release containing only the MSIX
bundle and upload file; it does not rebuild or publish the regular Windows
installers or updater manifest.
Partner Center signs Store submissions; the package identity and visual assets
are defined in `src-tauri/windows/Package.appxmanifest.template`.

Noesis checks the Windows package signature kind before enabling its updater.
Store-signed packages rely on Microsoft Store updates. Unpackaged installers
and non-Store-signed packages retain the in-app updater. If the signature
check fails, the updater stays disabled rather than risk conflicting with
Store-managed updates.

The package targets Windows 10 version 1809 or later and uses the installed
Evergreen WebView2 Runtime. Windows 11 includes that runtime, and most Windows
10 devices have it; test the MSIX on a clean Windows 10 machine before
submission. Partner Center performs official package certification; the
optional Windows App Certification Kit is deprecated.

## Verification

```powershell
npm run build
npm test
npm run test:excalidraw
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
```

`npm test` runs the JavaScript regression suite and Rust tests. The standalone
Excalidraw test covers interaction helpers not included in that script.

