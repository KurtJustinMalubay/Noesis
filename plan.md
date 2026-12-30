# Noesis Gamification v3 — Progress & Design Redesign Notes

## Status (branch `gamified`, QA-ready baseline)

### Done (implemented)
- [x] Gamification foundation
  - [x] Additive SQLite migration v20: `user_progress`, `daily_quests`, `xp_events`
  - [x] `src/types/gamification.ts` shared types
  - [x] `src/lib/gamification.ts` (XP math, level formula, streak/freeze, quest generation)
  - [x] `src/db/repositories/gamificationRepo.ts` (award XP, dedupe by reference, quests/progress)
  - [x] `src/hooks/useGamification.ts` + `gamification:updated` refresh event
- [x] Shell / nav / polish
  - [x] UTF-8 mojibake fixes (`Â·` -> `·`, `â€¦` -> `…`)
  - [x] Tactile button utility (`.btn-tactile`, `.btn-tactile-primary`) with reduced-motion guard
  - [x] Mobile bottom tab bar: `Home / Study / Learn / Review` (hidden during modal/lesson focus)
  - [x] Sidebar label polish (`Dashboard` -> `Home`) + primary `Review` action
- [x] Home (Today) remodel (DashboardView)
  - [x] Hero Next Quest card (space + concept + goal + `Quick 5/Focus 15/Deep 30` + `START (+20 XP)`)
  - [x] Momentum strip (streak, XP, daily goal progress, weekly dots)
  - [x] Due review strip (`REPAIR (+15 XP)`)
  - [x] Daily quests card (3 quests)
  - [x] Calm return banner: “Welcome back. We saved your place.”
  - [x] Old stats demoted below fold under collapsible “Progress overview” (collapsed by default for less clutter)
- [x] Study Path mode (MVP)
  - [x] `pathModel.ts` flattens DAG nodes/edges into ordered sections/states
  - [x] `StudyPathView.tsx` vertical path with state icons/labels + auto-scroll to active
  - [x] `PathMapToggle.tsx` (`Path | Map`)
  - [x] Wired into Study view (MainWorkspaceContent), mode persisted in localStorage (default Path)
- [x] Session/quiz gamification touches (MVP)
  - [x] Lesson page XP awards (deduped reference)
  - [x] Quiz correct XP + combo bonus milestones
  - [x] Missed objective questions re-queued in-session
  - [x] `Ask Tutor why` hook (optional prop)
  - [x] Payoff panel (XP/accuracy/daily goal/quests)
  - [x] Flashcard grading records `repair_or_cards` quest progress

### Partial / needs follow-up
- [x] Learn/Curriculum Path mode (wired via `PathMapToggle` + `StudyPathView` in `CurriculumTreeDagView.tsx`, persisted in `noesis.learnViewMode`)
- [ ] “Repair node” quest credit explicitly counted when repairing/retesting a rusty node (flashcard reviews are wired)
- [x] Settings: Daily XP goal selector (`20 / 50 / 100`) + sound-effects toggle UI (`noesis.soundEffects`)
- [x] Sound cues (Web Audio) + Settings toggle (`src/lib/sound.ts` wired to `QuizArena.tsx` and `SettingsModal.tsx`)
- [ ] End-of-session payoff as a dedicated 2-second full-screen moment (`SessionPayoffPanel` upgraded with animated XP count-up, clean daily goal bar, and quest checkmarks)
- [ ] Path node states: true “rusty/cracked” based on SRS due/weakness signals (`StudyPathView` renders `Needs repair` cards cleanly once `dueNodeIds` is passed)
- [x] Desktop right-side quest preview panel in Path mode (sticky detail panel in `StudyPathView.tsx` showing prereqs, est. time, XP reward, and action CTA)
- [ ] Full manual QA pass + polish from QA findings

### Validation
- [x] `npx tsc --noEmit` passes
- [x] `npm run build` passes

---

## Problem to solve (QA feedback)

The current Path mode is functional but **too bland and too Duolingo-like**:
- Circle nodes on a winding snake read as a kids/game clone, not Noesis.
- It wastes vertical space and hides useful context (what is this concept, why now, how long, what reward).
- It loses Noesis’s identity (concept graph / structured learning / calm editorial feel).
- The visuals feel generic compared to the “Warm paper / Nordic frost” product direction.

The goal is **not** “more game”. The goal is **clearer, calmer, more motivating progress**.

---

## Redesign direction: “Guided Study Trail” (replace Duolingo-snake)

### Design intent
Make Path mode feel like a **field guide / course trail / expedition checklist**:
- adult, calm, tactile, readable
- progress is obvious at a glance
- each step has context (not just a bubble)
- keeps Noesis identity: structured concepts, mastery, evidence, next-step clarity

### What changes

1. **Replace circle-snake with a vertical trail of concept cards (timeline rail)**
   - Left side: subtle rail/line with node markers (dot/check/lock/refresh).
   - Right/main: concept cards.
   - Keep a *gentle* alternating offset only as a small accent on desktop if desired; primary layout is readable vertical trail (not a winding game board).

2. **Card content (compact but informative)**
   - Title (concept name)
   - Status chip: `Ready`, `Mastered`, `Needs repair`, `Locked`, `Checkpoint`
   - 1-line summary/goal (existing `summary_hint`)
   - Meta row: `~5 min` (or session preset), `+20 XP` / `+15 XP repair` / `+50 XP checkpoint`
   - Prereq hint for locked items (“Unlocks after: X” / “1 prereq”)

3. **State treatment (theme-token based, no new palette)**
   - **Active / Ready:** paper panel + accent border/ring, primary tactile `START` button, small “Next step” label.
   - **Mastered:** muted success tint, check icon, “Review” secondary action.
   - **Needs repair:** warning tint/border, refresh/crack icon, `REPAIR` CTA.
   - **Locked:** muted surface, lock icon, no CTA (only explanation).
   - **Checkpoint:** slightly larger card, “Checkpoint” badge, stronger accent/success styling depending on state.

4. **Section headers become editorial milestones (not tiny pills only)**
   - `Section 1 · Foundations` with progress count (`2/5 mastered`) and a subtle divider.
   - Optional short section intent text later.

5. **Better motion (calm, purposeful)**
   - Active card gently emphasized (soft shadow/ring), not bouncy game pulse.
   - Unlock/completion: subtle lift + checkmark settle + XP chip fade (respect `prefers-reduced-motion`).
   - Auto-scroll to active card on open (already present).

6. **Desktop layout improvement**
   - Center trail (max readable width) + optional right-side “Quest details” panel for selected node (why next, prereqs, actions).
   - Avoid giant empty canvas feeling.

7. **Mobile layout improvement**
   - Single-column thumb-friendly cards.
   - Primary action always visible on active card (no tiny tap target bubbles).
   - Bottom tab bar remains the main nav; path content gets safe bottom spacing.

### Keep
- `Path / Map` toggle (Map remains the true DAG/power view)
- Existing DAG rendering for Map mode
- Existing theme system and CSS vars
- XP/streak/quest mechanics (subtle, calm)
- No mascot, no hearts, no guilt copy

### Avoid
- Cartoon coins/gems/characters
- Candy-path winding level map as the main visual
- Overly bright saturated colors outside theme tokens
- Excessive animation/confetti

---

## Implementation plan for the redesign (next pass)

### Phase R1 — Visual redesign (Path mode only, low risk)
- [x] Replace node bubbles in `StudyPathView.tsx` with trail cards (reuse existing state model)
- [x] Add section progress counts + clearer section headers (with horizontal progress bars)
- [x] Add active quest card CTA and locked prereq explanation inline (names missing prerequisite titles)
- [x] Keep `pathModel.ts` API stable (only extend if needed)

### Phase R2 — UX depth
- [x] Add “why this is next” / prereq context (inline on cards + prerequisite checklist in detail panel)
- [ ] Add due/weakness-driven `needs_review` state using real review signals
- [x] Add desktop quest-details side panel (sticky right-side panel on `xl+`)

### Phase R3 — Polish
- [x] Tighten tactile button physics (`.btn-tactile`, `.btn-tactile-primary`, `.btn-tactile-secondary`) and clean `PathMapToggle`
- [x] Add persistent momentum presence (`SidebarMomentumCard` + `MobileMomentumChip`)
- [x] Remodel `DashboardView` (remove duplicate ring+bar, add Level progress + Streak Freeze shield, horizontal quest progress bars, honest `Next step` card)
- [x] Upgrade `SessionPayoffPanel` with animated XP count-up + reduced-motion support
- [ ] QA on mobile + desktop + empty/locked/mastered states in the live Tauri app

## Acceptance criteria for redesign
- Path mode no longer reads as a Duolingo clone.
- A user can understand “what to do next” in < 3 seconds.
- Each node shows enough context (title + status + action/reason).
- Looks consistent with existing Noesis themes (warm/calm/editorial).
- Mobile is thumb-friendly; desktop uses space well.
- No regression to Map mode or existing study/lesson flows.

---

## Phase R4 — Full UI/UX QA, Critique & College-Student Audit (Verified Live Scan)

*Based on a live full-app scan of `http://localhost:1420/` at Desktop (`1280x800`) and Mobile (`390x844`), across `Daylight` and `Mica dark` themes.*

### 1. Critical & High-Priority Bugs Found (Fix First)

#### Mobile (`390x844`) Blockers
- **P0 — `Path | Map` toggle occluded behind `MobileAppHeader`:** On `Study` (`Path` & `Map`) and `Learn`, `PathMapToggle` sits at `top-3 right-3` (`~13px` from top), directly behind the `48px` `MobileAppHeader` and `MobileMomentumChip`. Only ~3px of its bottom border is visible, trapping mobile users in `Map` mode if they ever enter it.
  - *Fix:* Position `FloatingProgressHeader` and `PathMapToggle` below the mobile header (`top-[calc(env(safe-area-inset-top)+3.5rem)] shell:top-4`) or integrate `Path | Map` cleanly into a sub-header bar on mobile, and increase toggle tap height to `>= 40px–44px`.
- **P0 — `MobileTabBar` (`z-[85]`) occludes `Your profile` & `Settings` in the mobile drawer:** When the mobile navigation drawer opens, `MobileTabBar` stays on top (`z-[85]` > `--z-mobile-drawer: 80`), completely blocking `Your profile` and `Settings` (and `MobileTabBar` should also hide when `isMobileMenuOpen` is true!).
  - *Fix:* Pass `hidden={... || isMobileMenuOpen}` to `MobileTabBar` and align drawer/tab-bar z-index tokens.
- **P1 — `Flashcards` / `Review` modal background bleed on mobile:** The modal container is translucent on mobile, letting underlying `Learn` text (`"No curriculum maps yet..."`) bleed through `"You're all caught up"`.
  - *Fix:* Give the modal surface an opaque `bg-[var(--color-panel)]` background.
- **P1 — Closed sidebar sliver (`~22px`) peeking at left edge in mobile `Study (Map)`** & **`Open tutor` FAB (`37x43px`) overlapping `Map` zoom toolbar `<` button** + **below `44px` touch target**.
- **P1 — Mobile `Excalidraw` route leaves `Study` highlighted** in `MobileTabBar` (or lacks an active indicator/back cue).

#### Desktop (`1280x800`) Bugs
- **P0 — `Quiz average` displays `0.85%` instead of `85%`:** `DashboardView` formats `averageQuizScore` (`0.85`) without multiplying by `100` (while `Recent quizzes` and `Lowest` correctly show `85%`).
- **P1 — `Open tutor` FAB pierces modal backdrops & overlaps bottom-right toast:** `Open tutor` (`z-30`) stays bright above dark modal overlays (`Review` / `Flashcards`) and collides with `"Saved on this device."` toasts.
  - *Fix:* Hide `Open tutor` whenever `activeModal !== "none"` and offset toasts above the tutor dock.
- **P1 — `Map` node Lesson drawer covers `Path | Map` toggle & clips bottom zoom bar (`"Arrange automa..."`):** When the right-side Lesson drawer (`~540px`) opens in `Map` mode, the canvas controls don't shift left or hide.
- **P1 — `Map` `Section 1` header sits behind `FloatingProgressHeader` at default `126%` zoom:** Add top-clearance padding to `DagCanvas` initial fit-to-screen camera.
- **P1 — `Settings` `<select>` dropdowns show double arrows** (custom chevron + native browser caret — add `appearance-none`).
- **P2 — `Excalidraw` empty state has no inline CTA button** (`"Create a board to sketch diagrams and notes."` forces users to hunt for `+ New board` in the sidebar), and opening `Lesson` from `Excalidraw` clips the empty-state text.
- **P2 — `Concepts mastered` breakdown omits `unlocked` count** (`3/10` displays `3 mastered · 1 in progress · 3 locked` = 7, hiding the `3` ready concepts).
- **P2 — `Progress overview` `Study spaces` list clips `Quantitative Methods`** (`useFitItemCount` caps to 1 item even though header says `2 active study spaces`).
- **P2 — `Settings -> Shortcuts` documents `Calendar` (`Ctrl+2`)** even when `Calendar` is disabled/not in nav, and `Settings -> Archive -> Close` unexpectedly re-opens `Settings`.

#### Data & Preview Consistency
- **Preview dataset sync:** Seed `curriculumTrees` (`Fourth Year First Semester`) for **Learn**, seed sample `dueCards` for **Review** so `Home` (`4 due`) matches `Review`, and ensure `previewData.ts` nodes have sample `lesson_markdown` (or `is_hydrated: 0` when none) so `"Lesson hydrated"` matches `"No lesson yet"`.
- **Streak vs. Weekly consistency alignment:** `Home` `Momentum` shows `6 days` streak while `M T W T F S S` shows `0/7 days` (flashcard-only). Unify or clearly label `Daily XP` vs. `Reviews`.

---

### 2. College Student Persona Audit (Desktop vs. Mobile)

#### Desktop Student ("Library / Deep Study / Exam Cram")
- **Strengths:** Clean editorial hierarchy, `Next step` + `Up next on your trail`, `Study` Trail + sticky right-side detail panel, `Mica dark` theme adapts cleanly.
- **Improvements to make it feel effortless:**
  1. **Keyboard-first Trail navigation:** `ArrowUp` / `ArrowDown` (or `j` / `k`) to move through Trail cards + `Enter` to open the lesson/quiz, without touching the mouse.
  2. **Clean workspace transition:** When opening the `Lesson` drawer in `Map` mode, shift/inset top-right `Path | Map` and bottom zoom controls so nothing is clipped.
  3. **In-canvas `Excalidraw` quick start:** Add a primary `+ New board` button right in the `Excalidraw` empty state.
  4. **Global Search clarity:** Clicking `Search` in the sidebar should focus a clear search input/palette rather than silently inserting an inline filter box.

#### Mobile Student ("Commute / Between Classes / 5-Min Recall")
- **Strengths:** Zero horizontal overflow (`390px` clean across all views), readable single-column cards, clear `MobileMomentumChip` (streak + XP ring).
- **Improvements to make it genuinely thumb-friendly:**
  1. **Unblock core mobile controls:** Fix `Path | Map` toggle position below `MobileAppHeader`, hide `MobileTabBar` when the hamburger drawer is open so `Settings` & `Profile` are reachable, and add theme/search access inside the mobile drawer.
  2. **Clean modal & FAB layering:** Make `Flashcards`/`Review` modal opaque on mobile, hide `Open tutor` when modals are open, and ensure `Open tutor` meets `44x44px` touch targets without overlapping `Map` zoom controls.
  3. **Expandable Trail details on `< xl`:** Tapping a card on mobile/tablet should show an inline/bottom-sheet summary + prerequisites before launching.

---

### 3. Execution Checklist (Phase R4)

#### Phase R4.1 — Mobile & Desktop Layout Blockers (Immediate)
- [x] Hide `MobileTabBar` when `isMobileMenuOpen` is true so `Profile` and `Settings` are clickable in the mobile drawer.
- [x] Reposition `FloatingProgressHeader` and `PathMapToggle` below `MobileAppHeader` on `< 760px` (`top-[calc(env(safe-area-inset-top)+3.75rem)]`) and give `Path | Map` `min-h-10` touch targets.
- [x] Fix `Quiz average` `0.85%` -> `85%` in `previewData.ts` and include `unlockedCount` (`ready`) in `Concepts mastered` breakdown in `DashboardView.tsx`.
- [x] Hide `Open tutor` FAB when any modal is open (`isModalOpen`), raise toast clearance (`AppGlobalOverlays.tsx`), and fix `min-h-11 min-w-11` mobile touch target + `Map` zoom-bar clearance.
- [x] Make `Modals` backdrop opaque/blurred (`z-[var(--z-modal)]`) and fix `SettingsModal` double `<select>` arrows (`appearance: none` on `.settings-dropdown`).

#### Phase R4.2 — Map, Excalidraw & Preview Data Polish
- [x] Add top clearance to `DagCanvas` initial fit-to-screen camera (`Section 1` below `FloatingProgressHeader`) and hide `Path | Map` when the `Lesson` drawer is open.
- [x] Add an inline `New board` CTA to `ExcalidrawWorkspace` empty state.
- [x] Sync `previewData.ts` with `PREVIEW_DUE_CARDS` and sample `lesson_markdown` so `Review` and `Lesson` drawers match `Home` (`curriculumTrees` preview seeding still optional).
- [x] Fix `Shortcuts` list in `SettingsModal` and fix locked-card hover inset (`-inset-px rounded-[inherit]`) in `StudyPathView.tsx`.

#### Phase R4.3 — Student Flow & Verification
- [x] Add keyboard navigation (`ArrowUp`/`ArrowDown`) and `< xl` inline prerequisite pills to `StudyPathView.tsx`.
- [x] Wire `dueNodeIds` from `store.dueCards` into `StudyPathView` (`Needs repair` cards).
- [x] Explicitly count node repair completions toward `repair_or_cards` daily quest.
- [ ] Re-run full Desktop (`1280x800`) + Mobile (`390x844`) + Dark Theme QA scan on `http://localhost:1420/` and live Tauri app.

---

## Phase R5 — Final 3-Perspective Screen Audit & Next Plan

### 1. Screen-by-Screen Findings (Student · Professor · UI/UX Designer)

1. **Home (`DashboardView.tsx`)**
   - *UI/UX Designer:* Clean editorial hierarchy (`Next step` hero, `Up next on your trail`, `Momentum` with `LV` + `Daily goal` + `Next level` + `Streak Freeze`, `Review due`, `Daily quests`, collapsed `Progress overview`), zero duplicated `Continue studying` or duplicate 7-day dots.
   - *Student:* 1-tap **Quick study spaces** switcher pills let you jump straight into any course's trail.
   - *Professor:* `Next step` + `Up next` clearly prioritize `in_progress` concepts before new ones, though **deadline-to-study linking** (jumping from `Next deadline` directly to the due course's next unmastered node) is still one click removed via Calendar.

2. **Study (`StudyPathView.tsx` & `DagCanvas.tsx`)**
   - *UI/UX Designer:* Timeline rail cards, editorial section bars, hover-reveal fog on locked cards, smooth `maskImage` top scroll fade, and sticky `xl+` detail panel feel cohesive and calm. *Gap:* When clicking `Repair` on a `Needs repair` card (`dueNodeIds`), `onStartNode` currently opens the Lesson drawer rather than jumping straight to a quick 60s repair/flashcard sprint.
   - *Student:* Quick filter pills (`All / Ready / Repair / Mastered`) + `Next step` jump + `ArrowUp`/`ArrowDown` nav make long trails easy to scan. *Gap:* `Enter` on a focused card selects it rather than launching it directly when already selected.
   - *Professor:* Prerequisite dependencies (`Unlocks after X`, `< xl` prerequisite chips, sticky prerequisite checklist) are explicit and pedagogically sound.

3. **Learn (`CurriculumTreeDagView.tsx`)**
   - *UI/UX Designer & Student:* Shares `PathMapToggle` + `StudyPathView` cleanly, with `FloatingProgressHeader` and top fade aligned.
   - *Gap (Preview & Onboarding):* Browser dev preview (`previewData.ts`) does not yet seed a sample `curriculumTree` (`Fourth Year First Semester`), so `Learn` renders empty in browser preview even though `Home` reports `1 curriculum map`.

4. **Lesson & Quiz (`LessonReader.tsx` & `QuizArena.tsx` + `SessionPayoffPanel.tsx`)**
   - *Student & UI/UX Designer:* Footer `Quiz / Make quiz` CTA is now clearly labeled (`btn-tactile-primary`), Web Audio cues (`sound.ts`) and `Ask Tutor why` are wired, and `SessionPayoffPanel` animates XP count-up.
   - *Professor:* Re-queuing missed objective questions in-session enforces mastery without Hearts lockout; however, **explicit `repair_or_cards` quest credit** on completing a `Needs repair` node quiz and a **dedicated 2-second end-of-session payoff celebration** are still open.

5. **Review (`ReviewQueueModal.tsx`), Excalidraw, Settings & Shell (`WorkspaceSidebar.tsx`, `MobileTabBar.tsx`)**
   - *UI/UX Designer:* `MobileTabBar` hides cleanly when the mobile drawer opens, `Dark mode` and `Search` are reachable in the mobile drawer, `<select>` double carets are fixed, `Modals` backdrop is opaque/blurred, and `Excalidraw` has an inline `New board` CTA.
   - *Remaining Polish:*
     - `Open tutor` FAB still sits near the right edge on narrow mobile viewports (`390x844`) over scrolled cards.
     - `Settings -> Archive -> Close` re-opens `Settings` (`Modals.tsx` `onBackToSettings`).
     - `Weekly consistency` dots reflect flashcard reviews while `Streak` reflects `daily_xp >= daily_goal` (can diverge if a student only does lessons/quizzes).

### 2. Phase R5 Action Plan (Final Polish & Mastery Loop)
- [x] **Repair-first launch:** Clicking `Repair` on a `Needs repair` card in `StudyPathView` opens the due flashcards/repair quiz directly and credits `repair_or_cards` quest progress on completion.
- [x] **Seed sample Curriculum Map in `previewData.ts`:** Populate `Learn` with `Fourth Year First Semester` in browser dev preview so `Home` and `Learn` match 100%.
- [x] **Unify activity dots & deadline jump:** Light up `Weekly consistency` dots on any XP-earning day (lessons/quizzes/flashcards) and add a 1-tap `"Study for deadline"` action when a deadline is ≤ 7 days away.
- [x] **Final live Browser QA:** Re-run Desktop (`1280x800`) and Mobile (`390x844`) checks on `http://localhost:1420/` via headless Edge (`Learn`, `Study Path/Map`, `Home`, `Review`, `Settings`, `Mobile Drawer`).