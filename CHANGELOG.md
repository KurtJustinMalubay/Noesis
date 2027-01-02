# Changelog

All notable changes to Noesis are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.2.2] - 2027-01-02

A brand identity, icon pipeline, boot splash, and interactive App Guide update.

### Added

- **New Noesis vector brand mark & icon pipeline (`scripts/sync-icons.ps1`)**
  - Pure SVG web/in-app assets (`src/assets/noesis-logo.svg`, `src/assets/noesis-nobg.svg`).
  - Zero-ringing 4× supersampled desktop/MSIX PNGs, 11-frame DPI-exact Windows `icon.ico` (`16`–`256` px), `64x64.png`, Android adaptive/round launchers (`#F4EEE3` background), and `play-store-512.png`.
- **Upgraded App Guide (`src/features/guide/components/AppGuide.tsx`)**
  - In-card **Topics** jump menu (`Core Loop`, `Tools`, `Customize`), workspace recovery prompt, and coverage for v2.1–v2.2.1 features (Syllabus/Graph toggle, Review Queue, Document Vault, Scholar's Folio, Calm Mode, Grounded Web Research).
  - Guide spotlight anchor regression test (`tests/verify_app_guide.ts`).

### Changed

- **BootSplash (`src/shared/layout/BootSplash.tsx`):** Added `READY_HOLD_MS = 1200` so the splash remains visible briefly after startup readiness before fading out.
- **Tauri build tracking (`src-tauri/build.rs`):** Added `cargo:rerun-if-changed` directives for icon assets and `tauri.conf.json`.

### Fixed

- Fixed broken `"lesson-open"` guide spotlight in default Syllabus (`StudyPathView.tsx`) view and missing spotlight anchors on `PathMapToggle.tsx`, `WorkspaceSidebar.tsx`, `MomentumStrip.tsx`, and `DashboardView.tsx`.

## [2.2.1] - 2027-01-02

A polish and maintenance patch refining mobile shell responsiveness, layout
spacing, sidebar/modal interactions, and repository documentation.

### Changed

- Mobile shell detection (`src/hooks/useIsMobileShell.ts`) and responsive layout
  refinements across workspace sidebar, study path, quiz arena, lesson reader,
  modals, and shared UI primitives.
- Removed internal/store-listing Markdown files from version control.

## [2.2.0] - 2027-01-02

A major feature and optimization release adding Scholar's Folio, Atelier
unlockables, Calm Mode, grounded web research, a procedural Web Audio SFX
engine, redesigned shared UI primitives, and a leaner, bug-fixed AI pipeline.

### Added

- **Scholar's Folio & Atelier (schema v22)**
  - Ink balance, longest streak tracking, focus-sprint sessions, daily activity
    heatmap rollup, daily warm-up rituals, milestone tiers, share cards, and
    unlockable archival themes, crests, and sound packs.
  - Exam readiness helpers and opt-in daily study reminders.
  - Calm Mode toggle to hide XP, streaks, combo badges, and daily quests while
    keeping spaced-repetition review active.
- **Grounded web research (schema v21)**
  - Rust-backed open-source lookup (Wikipedia, Wikibooks, MDN, arXiv), optional
    BYOK web search (Brave, Tavily, SearXNG), and Gemini Google Search grounding
    with monthly query caps and cached `web_source_cache` storage.
  - Source scoring, deduplication, and compact citation packing in
    `src/ai/sourceMerger.ts`.
- **Procedural Web Audio SFX engine**
  - Master gain (`noesis.soundVolume`), `DynamicsCompressorNode` soft limiter,
    pink-tinted transient noise buffer, subtle pitch jitter, per-cue cooldown
    throttling, voice cap, and Read-Aloud TTS suppression/ducking via
    `src/utils/speechState.ts`.
  - Redesigned DSP recipes for all four Atelier sound packs (`Archival Studio`,
    `Warm Woodblock`, `Soft Felt Piano`, `Fountain & Type`) without harsh square
    waves.
  - Selective cues for lesson page turns, locked-node thuds, downstream concept
    unlocks, and long (>3s) AI generation completions, plus pentatonic combo
    scaling.
  - Settings controls for Effects volume, unlocked Sound pack selection, and
    live preview.
  - Unit tests in `tests/verify_sound.ts` (`npm run test:sound`).
- **Shared UI primitives**
  - Added reusable `Button`, `Icon`, `ModalShell`, `ProgressBar`, `ProgressRing`,
    `ToggleSwitch`, and local font stylesheet (`src/styles/fonts.css`).

### Changed

- **AI token & prompt optimization**
  - Compressed system and wrapper prompts across curriculum, lesson, outline,
    worked-example, flashcard, quiz, grading, tutor, calendar plan, and OpenCode
    flows while preserving natural learner-facing output.
  - Dynamically scoped quiz generation and subjective grading instructions to
    the requested question types only.
  - Deduplicated redundant context in lesson pages, quiz retries, and worked
    examples (now using relevant-section extraction).
  - Moved tutor profile, math, follow-up, and concise directives inside
    `buildTutorPayload` for accurate budgeting and telemetry.
  - Compacted `<source ...>` XML tags in `sourceMerger.ts` to `[n] title`
    headers.
  - Removed dead single-shot lesson generation helpers and `parseQuizPayload`,
    and consolidated local-endpoint detection into `isLocalAiSettings`.
- **UI/UX refresh**
  - Updated Dashboard, Study Path, Curriculum DAG, Lesson Reader, Quiz Arena,
    Review Queue, Settings, Tutor Drawer, Calendar, and onboarding modals;
    removed obsolete `MobileTabBar.tsx` and old planning docs (`gamification.md`,
    `plan.md`).
- **Sound pack preview safety**
  - `previewSoundPack` no longer mutates the persisted active sound pack in
    `localStorage`.

### Fixed

- Raised Gemini request budget (`total: 24000`, `system: 1200`) in
  `fitRequestToProviderBudget` to stop silent 400-token system prompt truncation.
- Removed duplicate JSON schema injection from primary OpenAI-compatible system
  messages (kept only on 400/422 fallback) and removed triple schema injection
  in `parseOrRepairGeminiJson`.
- Fixed `toStandardJsonSchema` so explicit optional properties are not forced
  into `required` under strict JSON schema mode.
- Fixed severe mid-word column collapse in lesson tables by removing
  `overflow-wrap: anywhere` from `.prose th, .prose td` and using
  `word-break: normal; overflow-wrap: break-word; vertical-align: top;`.
- Normalized full-width citation artifacts (e.g. `【1†L1-L5】`) into `[1]`
  outside code spans and math blocks in `normalizeMathMarkdown.ts`.
- Added `"web-search-api-key"` to the Rust secure storage allowlist in
  `src-tauri/src/secure_storage.rs` so credential migration no longer fails
  with `"Unsupported AI credential identifier."`.

## [2.1.0] - 2026-12-31

A feature release focused on the daily study loop: a calmer, action-first
Today screen, a guided Study Path, mobile primary navigation, and a
persistent gamification engine (XP, streaks, daily quests) without
hearts, lockouts, or guilt-driven copy.

### Added

- **Today (Home) redesign**
  - Dominant next-quest hero card with study-space/concept context,
    `Quick 5 / Focus 15 / Deep 30` session presets, and a tactile
    `START (+20 XP)` button.
  - Compact momentum strip: streak flame, total XP, daily XP goal
    progress, and the 7-day review dots.
  - Due-review repair card and a three-quest Daily Quests card.
  - Calm returning-user banner: “Welcome back. We saved your place.”
  - Detailed stats, continue-studying lists, workspaces, quizzes, and AI
    usage moved into a collapsed-by-default **Progress overview** section.
- **Guided Study Path (Study view)**
  - Topological DAG-to-path flattener (`src/features/canvas/pathModel.ts`)
    with section grouping and node states: ready/active, mastered,
    needs review, locked (with prereq hints), and section checkpoints.
  - Vertical winding path UI with icon + label state indicators,
    auto-scroll to the recommended node, and a `Path / Map` segmented
    toggle. Map mode preserves the existing zoomable DAG.
  - Path/Map preference persisted per device; Path is the default.
- **Mobile navigation**
  - Four-tab bottom bar: `Home`, `Study`, `Learn`, `Review`, hidden during
    modals and focused lesson sessions.
  - Compact momentum chip in the mobile header and a momentum card in the
    sidebar.
- **Gamification engine**
  - Additive SQLite migration (schema v20) with `user_progress`,
    `daily_quests`, and `xp_events` tables.
  - XP awards for lesson slides, correct answers, combo bonuses, node
    completion/repair, checkpoints, and quests, with reference-based
    duplicate-event protection.
  - Level formula `floor(sqrt(xp / 100)) + 1`, streak tracking with
    automatic streak-freeze forgiveness, and midnight daily-quest
    generation.
  - `useGamification` hook with a global refresh event.
  - Settings controls for the Daily XP Goal and Sound Effects.
- **Focus-session feedback and payoff**
  - Quiz XP and 3+ answer-combo bonuses with inline feedback.
  - Missed objective questions are re-queued within the current session;
    there are no hearts or study lockouts.
  - Compact end-of-session payoff panel with XP gained, accuracy, daily
    goal progress, and completed quests.
  - Optional contextual “Ask Tutor why” entry point for incorrect answers.
  - Synthesized sound cues and haptic feedback with settings toggles.
- **Browser dev preview**
  - `npm run dev` outside Tauri loads a sample dataset and a no-op database
    so the interface can be explored in a browser. Disabled in production
    builds and whenever the Tauri runtime is present.

### Changed

- Sidebar primary navigation now labels the dashboard **Home** and exposes
  **Review** as a primary destination.
- Primary CTAs across Home, lessons, quizzes, and modals use the shared
  tactile press style (`.btn-tactile`).
- Mobile header, floating progress header, toasts, and tab-bar spacing were
  adjusted for safe areas and to prevent overlap.
- Lesson hydration state and legacy lesson-page reconstruction were
  refactored for more reliable page building and progress tracking.
- Curriculum DAG and tutor drawer received small consistency and spacing
  improvements.

### Fixed

- Corrected UTF-8 mojibake in UI strings (`Â·` → `·`, `â€¦` → `…`, and
  related sequences) across dashboard, tutor, quiz, settings, calendar,
  flashcards, and shared dialogs.
- Fixed toast positioning so it no longer collides with the mobile tab bar.

### Notes

- The Learn/Curriculum view continues to use its existing DAG/map
  experience; a curriculum-specific guided path is planned for a later
  release.
- The browser preview dataset is for UI exploration only and never ships
  in production builds.

[2.2.2]: https://github.com/KurtJustinMalubay/Noesis/compare/v2.2.1...v2.2.2
[2.2.1]: https://github.com/KurtJustinMalubay/Noesis/compare/v2.2.0...v2.2.1
[2.2.0]: https://github.com/KurtJustinMalubay/Noesis/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/KurtJustinMalubay/Noesis/compare/v2.0.2...v2.1.0
