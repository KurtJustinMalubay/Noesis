# Changelog

All notable changes to Noesis are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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

[2.1.0]: https://github.com/KurtJustinMalubay/Noesis/compare/v2.0.2...v2.1.0
