# Noesis Full UI/UX Remodeling Plan (v3 — Agent & Swarm Ready)

> **Instructions for AI Coding Agents (OpenCode / Iceman / Swarm):**
> This is a **complete, one-shot, self-contained specification** for remodeling the **Noesis** study application.
> Read **Section 0 (Current State & Known Layout Snapshot)** and **Section 11 (Swarm Safety & Parallel Workstreams)** *before* editing any files. Do **not** rewrite the existing theme system, do **not** invent new hex colors outside existing CSS theme variables, and do **not** cross workstream file boundaries during parallel execution.

---

# 0. Current State & Existing Layout Snapshot

*(Context for agents that cannot see screenshots or prior sessions.)*

### Tech Stack & Architecture
* **App:** Noesis — local-first desktop & mobile study app built with **Tauri + React + TypeScript + Tailwind + SQLite**.
* **Existing Features (MUST PRESERVE, DO NOT DELETE):**
  * **Study Spaces** (e.g., *Marine Law: Marine Transportation*, *Quantitative Methods*)
  * **Curriculum Maps** (e.g., *Fourth Year First Semester*)
  * **Interactive DAG Concept Graph** (layered sections, prerequisite edges, zoom/pan controls)
  * **Paginated Lessons, Quizzes, Flashcards, Active Recall / Spaced Repetition (SRS)**
  * **Socratic Tutor** (floating bot button + chat view with `+ Lesson context` attachment)
  * **Excalidraw** (drawing boards)
  * **Study Calendar** (month grid, study spaces, daily agenda, `+ Add event`)
  * **Themes:** Multiple custom themes including **`Warm paper`** (cream background `#F5F2EA`-style, dark brown primary accent, muted sage green mastery accent, soft rounded borders) and **`Nordic frost`**.

### Exact Current UI & What Must Change
1. **Current Dashboard (`Home`):**
   * Opens with greeting (`Good evening, KURT`) and subtitle (`2 active study spaces Â· 1 curriculum map`).
   * **Known UTF-8 Bug to Fix:** Middle dots render as `Â·` instead of `·` and ellipsis renders as `â€¦` instead of `…` in several UI strings (including Dashboard subtitle, stat cards, `Continue studying` list, and Socratic Tutor input placeholder `Ask about a conceptâ€¦`).
   * Shows a **2×2 stat grid**: `Concepts mastered (4/14, 29%)`, `Reviews today (0/20 + M T W T F S S Daily goal dots)`, `Due flashcards (0)`, `Quiz average (11%, 1 done)`.
   * Below that is a `Continue studying` card listing `3 ready` concepts (`Hypothesis Testing`, `Vessel Registration`, `International Maritime Organization`).
   * **Problem:** Opening to a `11%` quiz average and cold metrics is demotivating and makes users manage the app instead of studying.
2. **Current Study View (`Marine Law`):**
   * Displays the DAG zoomed out to **`34%`** on mobile with bottom zoom bar (`+`, `34%`, `-`, compass, `More`, `<`).
   * Sections stack top-to-bottom (`Section 1: Admiralty Law Basics [Mastered]` → `Section 2: Vessel Registration, IMO [Lesson not yet prepared, 1 prereq]` → `Section 3: Maritime Safety Standards, Cargo Liability, Marine Pollution Regulations [Locked]` → `Section 4: Port State Control [Locked]`).
   * **Problem:** At `34%` zoom on mobile, nodes are unreadable and require pinching/panning just to start studying.
3. **Current Learn View (`Fourth Year First Semester`):**
   * Same zoomed-out `34%` DAG issue showing `Core Foundations` → `Systems & Engineering`.
4. **Current Navigation:**
   * All navigation lives inside a **hamburger sidebar drawer**: `New chat`, `Dashboard`, `Calendar`, `Learn`, `Study`, `Excalidraw`, `Recent` (`test Study Chat`, `hello Study Chat`), and bottom profile (`KURT`, Settings gear).
   * **Problem:** Core daily loops are hidden behind a menu drawer on mobile.
5. **Current Socratic Tutor:**
   * Floating rounded brown robot button on bottom-right opens a standalone blank chat (`"What would you like to learn?"` with suggestion pills `"Explain a concept step by step"` and `"Help me make a study plan"`).
   * **Problem:** Disconnected from the active quiz/lesson feedback loop.

---

# 1. Core Remodeling Vision

Noesis should become:

> **A calm, tactile, Duolingo-inspired learning path where every study session feels like a snappy, rewarding run—moving the learner forward one visible step at a time.**

### What We Borrow from Duolingo (Retention Mechanics)
* **Zero cognitive friction:** Opening the app answers *"What do I tap right now?"* in under 3 seconds.
* **Vertical Winding Path:** Linear, thumb-friendly milestone nodes at 100% scale (with the existing DAG tucked behind a **`Path / Map`** toggle).
* **Zero-Distraction Full-Screen Sessions:** One beat per screen (lesson slide → quick check → flashcard → next slide), animated top progress bar, instant green/red bottom feedback bar.
* **Tactile Press Physics:** Chunky 3D-pressable buttons using existing theme colors (`border-b-4 active:border-b-0 active:translate-y-[3px]`).
* **Effort-Based XP, Combos, Daily Quests, Streaks with Forgiveness, & Rusty/Cracked SRS Nodes.**

### What We Keep Calm & Adult (Like *Brilliant* & *Morso*)
* **Preserve existing themes** (`Warm paper`, `Nordic frost`, etc.). Do NOT introduce neon/cartoon palettes.
* **No strict Hearts/Energy lockout:** Never block a student from studying because they got a question wrong. Re-queue missed questions instead.
* **Zero guilt-tripping:** Never say *"You broke your streak"* or *"You failed."* Use *"Welcome back, we saved your place."* and **Streak Freezes / Grace Days**.
* **No childish mascot nagging, no fake urgency countdowns, no public leaderboards in MVP.**

---

# 2. The Core Daily Loop

Every architectural and UI decision must serve this single loop:

**Open → Tap Active Node → Zero-Distraction Session → Instant Bottom-Bar Feedback → 2-Second XP Payoff → Unlock Next Node**

---

# 3. Navigation & Responsive App Shell (Mobile + Desktop)

### Mobile (`< 768px`)
* **Bottom Tab Bar (4 primary tabs, always visible outside Focus Session):**
  1. **`Home`** (`Today` — next action, streak/momentum strip, daily XP goal, due review)
  2. **`Study`** (`Path` — vertical winding milestone path with `Path / Map` toggle)
  3. **`Learn`** (Curriculum units stacked vertically on mobile with `Path / Map` toggle)
  4. **`Review`** (SRS repair queue: Quick Recall / Focus Review / Deep Review)
* **Compact Top Header (per page):** Active space title, Streak Flame + XP chip, and a **`Menu / Tools`** button opening the drawer for secondary views (`Calendar`, `Excalidraw`, `Vault`, `Recent Chats`, `Settings`, Profile).
* **Floating Socratic Tutor Button:** Keep accessible on non-session screens, and integrate directly as a contextual chip (`Ask Tutor why`) inside Focus Sessions.

### Desktop (`>= 768px` / `>= 1024px`)
* **Quiet Left Sidebar (compact, collapsible):** Same 4 primary destinations (`Home`, `Study`, `Learn`, `Review`) at the top with stronger active highlight, separated cleanly from secondary tools (`Calendar`, `Excalidraw`, `Vault`, `Recent Chats`, `Settings`).
* **Top Bar / Content Width:** Center primary reading/quest cards at readable max-width (`max-w-3xl` to `max-w-4xl`) on `Home`. Allow `Study` / `Learn` in **`Map Mode`** to occupy full available viewport width.
* **Split/Drawer Support on Desktop:** In `Path Mode`, clicking a node can open a clean right-hand quest preview drawer (estimated time, XP reward, `START` button) while keeping the path visible. In `Focus Session`, hide the sidebar for true focus.

---

# 4. Page-by-Page Specifications

## 4.1. Home (`Today` — Replaces Old Dashboard Hero)
* **Above the Fold (Keep Clean & Action-First):**
  1. **Compact Momentum Strip:** Streak flame count, total XP, Daily XP Goal ring/bar (`daily_xp / daily_goal`), and the 7-day dots (`M T W T F S S`).
  2. **Hero Card — Continue / Next Quest:** Dominates the viewport. Shows:
     * Study Space badge & Concept Title (e.g., *Hypothesis Testing — Quantitative Methods*)
     * One-line goal (*"Evaluate statistical significance and p-values."*)
     * Session length pill selector: **`Quick 5`** | **`Focus 15`** | **`Deep 30`**
     * One chunky primary button: **`START (+20 XP)`** (using `border-b-4 active:translate-y-[3px]`)
  3. **Due Review Strip:** Compact card below hero: *"5-minute refresh keeps mastered nodes solid."* → **`REPAIR (+15 XP)`**.
  4. **Daily Quests Card:** 3 compact, checkable rows resetting at midnight (see Section 6).
* **Below the Fold (Demoted Stats):**
  * Existing `Concepts mastered`, `Quiz average`, `Due flashcards`, and `Continue studying` secondary items move cleanly into a collapsed or lower **"Progress Overview"** section so they never demoralize the user on arrival.
* **Returning After a Break (Missed Days):**
  * Show a calm banner: *"Welcome back. We saved your place."* with a 1-tap **5-Minute Recovery Quest** button.
* **Empty State (No Study Spaces Yet):**
  * Single inviting card: *"Start your first learning path"* with options to create a space, upload a document, or run a 2-minute sample quest.

## 4.2. Study & Learn (`Path Mode` Default + `Map Mode` Toggle)
* **Segmented Toggle at Top:** **`Path` | `Map`** (remember user preference per device/session, default to **`Path`** on mobile).
* **`Path Mode` (100% Scale Vertical Winding Path):**
  * Topologically flatten DAG sections (`Section 1 → Section 2 → Section 3…`) into a centered, gently winding vertical column of large, thumb-friendly milestone nodes (minimum `64px × 64px` touch target).
  * **Section Headers:** Clear divider pill (e.g., `Section 1 · Foundations`).
  * **Node States (Never color-only—always pair with icon + label):**
    * **`Mastered`:** Solid sage green fill + checkmark icon.
    * **`Active / Next Recommended`:** Highlighted primary accent + subtle pulsing ring + floating tooltip **`START +20 XP`**. **Auto-scroll here on mount.**
    * **`Needs Review (Cracked / Rusty)`:** Dimmed sage/amber border + subtle crack/refresh icon. Tapping launches a **60-second Repair Quiz (+15 XP)**.
    * **`Locked`:** Muted neutral fill + padlock icon + prereq label (e.g., `1 prereq`). Tapping shows a small popover explaining which node unlocks it.
    * **`Section Checkpoint (Boss)`:** Slightly larger landmark node at the end of a section gating the next section with a mixed mastery quiz (`+50 XP`).
* **`Map Mode` (Existing DAG Preserved):**
  * Keep the existing zoomable/pannable DAG intact with its bottom zoom controls (`+`, `%`, `-`, compass). Ensure labels remain legible and clicking any node opens the same Quest Start drawer/sheet.

## 4.3. Zero-Distraction Focus Session View
* **Shell:** Full-screen overlay/route (`100dvh`). Hide sidebar, bottom tab bar, and floating bot button.
* **Top Bar:** Close button (`X` with confirm if mid-quiz), thick animated **Progress Bar** (bounces subtly forward on each completed step), and subtle combo badge (`x2` / `3 streak`) when active.
* **One Beat Per Screen:** Never dump a scrolling wall of text. Paginate into crisp beats:
  * **Lesson Slide** → concise concept + optional worked example (`+2 XP`)
  * **Quick Check / Quiz Question** → chunky tappable choice cards (`+5 XP`)
  * **Flashcard** → flip to reveal + `Got it / Again` buttons (`+5 XP`)
* **Instant Bottom-Sheet Feedback Bar:**
  * Slides up from the bottom upon answering:
    * **Correct:** Crisp sage green background, short affirmation (*"Spot on."*), optional `+5 XP` / `Combo +5 XP` pop, chunky **`CONTINUE`** button.
    * **Incorrect:** Warm terracotta/amber background (*"Almost—here's why"* + concise explanation), one-tap **`Ask Tutor why`** chip (opens Socratic Tutor sheet with `+ Lesson context` auto-attached), chunky **`CONTINUE`** button.
  * **Re-queue to Heal:** Missed questions are pushed to the back of the current session queue so the learner must answer them right to complete the node (no Hearts lockout).

## 4.4. End-of-Session Payoff Screen (2-Second Hook)
* **Never silently redirect** when a session ends. Show:
  1. Clear headline (*"Node Complete"* / *"Node Repaired"* / *"Checkpoint Cleared"*).
  2. **Compact reward pills:** **`+25 XP`** (animated count-up), **`Accuracy %`**, and **Daily XP Goal Ring** filling up.
  3. Any newly completed **Daily Quest** badge pop.
  4. Single chunky **`CONTINUE`** button returning straight to **Path Mode**, where the completed node flips to *Mastered* and the next node unlocks with a brief pop animation.

## 4.5. Review (`Memory Queue`)
* Categorize cleanly: **`Due Now`** (grouped, never show scary overdue guilt counts like "87 overdue"), **`Weak Concepts`**, **`Recently Mastered`**.
* 3 clear launch modes:
  * **`Quick Recall (5 min · 5 cards)`**
  * **`Focus Review (15 min · 20 cards)`**
  * **`Deep Review (Mixed weak prerequisites)`**

## 4.6. Contextual Socratic Tutor
* Keep the standalone chat route reachable from the drawer/sidebar.
* Inside Focus Sessions, clicking **`Ask Tutor why`** opens a responsive **Bottom Sheet (mobile)** or **Side Drawer (desktop)** pre-loaded with:
  * Active lesson/concept title
  * The exact question and user's missed answer
  * Quick prompt chips: *Explain simpler*, *Give a hint*, *Worked example*, *Find missing prerequisite*.

## 4.7. Secondary Tools (Preserved As-Is, Lightly Polished)
* **Calendar:** Keep month grid + daily agenda + study space filters.
* **Excalidraw:** Keep boards view untouched; just apply UTF-8/button consistency.
* **Vault & Settings:** Keep functional. Add a simple **`Daily XP Goal`** selector (`Casual: 20`, `Regular: 50`, `Intense: 100`) and **`Sound Effects`** toggle in Settings.

---

# 5. Gamification & SQLite Data Contract

To keep implementation clean and safe for parallel agents, **all gamification state lives behind one clean TypeScript service + 3 additive SQLite tables**:

### New SQLite Tables (Additive Migrations Only — Do Not Alter Existing Tables)
```sql
CREATE TABLE IF NOT EXISTS user_progress (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 1,
  streak_count INTEGER NOT NULL DEFAULT 0,
  streak_freezes INTEGER NOT NULL DEFAULT 1,
  daily_xp INTEGER NOT NULL DEFAULT 0,
  daily_goal INTEGER NOT NULL DEFAULT 50,
  last_active_date TEXT -- YYYY-MM-DD local date
);

CREATE TABLE IF NOT EXISTS daily_quests (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL, -- YYYY-MM-DD
  type TEXT NOT NULL, -- 'complete_session' | 'combo_streak' | 'repair_or_cards'
  title TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0,
  target INTEGER NOT NULL DEFAULT 1,
  reward_xp INTEGER NOT NULL DEFAULT 15,
  completed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS xp_events (
  id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL, -- 'lesson_slide' | 'quiz_correct' | 'combo_bonus' | 'node_complete' | 'node_repair' | 'boss_complete' | 'quest_complete'
  amount INTEGER NOT NULL,
  reference_id TEXT,
  created_at TEXT NOT NULL
);
```

### Exact XP Math
* Lesson slide completed: **`+2 XP`**
* Correct quiz / flashcard answer: **`+5 XP`**
* Combo streak (3+ correct in a row): **`+5 Bonus XP`**
* Node completed: **`+20 XP`**
* Rusty/due node repaired: **`+15 XP`**
* Section Checkpoint (Boss) cleared: **`+50 XP`**
* Daily Quest completed: **`+15` to `+25 XP`**
* **Level formula:** `level = Math.floor(Math.sqrt(xp / 100)) + 1` (simple, smooth progression).
* **Hard Rule:** NEVER award XP for opening the app, navigating tabs, or changing settings. Use `xp_events` to prevent double-awarding the same event.

### Streak & Forgiveness Logic
* On every XP event, check `last_active_date`:
  * If `daily_xp >= daily_goal` and not yet counted today → increment `streak_count`, update `last_active_date`.
  * If a day was missed and `streak_freezes > 0` → consume 1 freeze automatically and keep `streak_count` intact (show calm notice: *"Streak Freeze saved your momentum"*).
  * If `streak_freezes === 0` → reset `streak_count` calmly without harsh messaging.
* **Daily Quests:** Generate 3 fresh quests at midnight local date if none exist for today.

---

# 6. Tactile UI, Audio & Accessibility Rules

* **Theme Preservation:** Strictly reuse existing CSS variables/Tailwind theme tokens (`Warm paper`, `Nordic frost`, etc.). Do NOT hardcode hex colors that break theme switching.
* **Chunky Button Utility:** Add a shared CSS/Tailwind class or component variant (e.g., `.btn-tactile` = `border-b-4 active:border-b-0 active:translate-y-[3px] transition-all`). Apply to primary CTAs, quiz choices, and feedback `CONTINUE` buttons.
* **Sound Cues (Optional, Web Audio API):** Tiny synthesized pop/chime on correct answer, soft low thud on miss, ascending chord on node completion. Respect a `soundEnabled` toggle in Settings and mute cleanly if audio context is blocked.
* **Accessibility:**
  * Respect `prefers-reduced-motion` (skip bounce/pulse/confetti animations when enabled).
  * All node states must use **icon + text label + position**, never color alone.
  * Full keyboard support inside sessions (`Enter` to continue, `1-4` keys for quiz choices on desktop).
  * Minimum `44px × 44px` touch targets on mobile.

---

# 7. Copy & Microcopy Rules

* **Use:** *"Your next step is ready"*, *"Start (+20 XP)"*, *"Spot on."*, *"Almost—here's why"*, *"Welcome back. We saved your place."*, *"Ask Tutor why"*, *"Node Complete"*, *"Node Repaired"*.
* **Never Use:** *"You broke your streak"*, *"You failed"*, *"You are behind"*, *"Don't lose your streak!"*, *"Only 2 hours left"*.
* **UTF-8 Check:** Ensure all strings use literal UTF-8 characters (`·` not `Â·`, `…` not `â€¦`).

---

# 8. Edge States (Loading, Empty, Error)

* **Loading:** Show calm, purposeful status text (*"Building your study path…"*, *"Preparing your session…"*), never a blank screen.
* **Empty:** Every empty view teaches the next step with one CTA (e.g., empty Review → *"Review quests appear after you complete your first node."*).
* **Error / Mid-Session Exit:** If a user closes a session early, preserve lesson progress safely; ask a brief confirmation only when quiz answers would be lost. Never show raw SQL/stack traces to users.

---

# 9. Swarm Safety & Parallel Workstreams (For OpenCode Agents)

To safely swarm multiple agents in parallel without merge conflicts, assign **strictly disjoint file ownership**:

| Workstream | Scope | File Ownership | Dependencies |
| :--- | :--- | :--- | :--- |
| **Agent A — Core Data & Gamification** | SQLite migrations (`user_progress`, `daily_quests`, `xp_events`), XP math service, streak/freeze logic, daily quest generator, React hook (`useGamification`). | `src-tauri/` migrations, `src/lib/gamification*`, `src/hooks/useGamification*` | None (runs first or in parallel using agreed TS types). |
| **Agent B — Shell, UTF-8 & Tactile UI** | Fix `Â·` / `â€¦` UTF-8 bugs, mobile **Bottom Tab Bar**, desktop compact sidebar polish, shared `.btn-tactile` utility, Web Audio cue helper. | Global layout/nav components, shared UI button/styles, `src/lib/sound*` | None. |
| **Agent C — Home (Today) Remodel** | Hero Active Quest card, compact Streak/XP/Momentum strip, Due Review strip, Daily Quests card, demoted stats section. | Home / Dashboard page & its subcomponents | Consumes `useGamification` (mock/interface-safe). |
| **Agent D — Path Mode (Study & Learn)** | Topological DAG-to-Path flattener, vertical winding node UI (Mastered / Active / Rusty / Locked / Boss), `Path / Map` toggle, auto-scroll to active node. | Study & Learn view components | Reads existing DAG data + node mastery state. |
| **Agent E — Focus Session & Payoff** | Full-screen one-beat-per-screen session view, animated top progress bar, bottom feedback sheet, re-queue missed items, `Ask Tutor why` contextual sheet, 2-sec Payoff screen. | Session / Lesson / Quiz runner components & Tutor sheet wrapper | Consumes `useGamification` to award XP. |

### Swarm Integration Rules
1. Define the **shared TypeScript types** (`UserProgress`, `DailyQuest`, `XpEventType`, `PathNodeState`) first so Agents C, D, and E can build against real types in parallel.
2. Do **not** let two agents edit the same global stylesheet or root router file simultaneously—route registration happens in one clean integration pass at the end.
3. Run TypeScript check (`tsc --noEmit`) and production build after merging each wave.

---

# 10. Phased Rollout & Acceptance Checklist

### Phase 1 — Core Loop & Polish
- [ ] UTF-8 glitches fixed (`Â·` → `·`, `â€¦` → `…`).
- [ ] Mobile Bottom Tab Bar (`Home`, `Study`, `Learn`, `Review`) + compact desktop sidebar.
- [ ] Home (`Today`) remodeled with Hero Quest Card, Momentum strip, and demoted stats.
- [ ] Shared `.btn-tactile` button physics applied across existing themes.

### Phase 2 — Vertical Path & Session View
- [ ] `Path / Map` toggle on Study & Learn, defaulting to `Path Mode` on mobile.
- [ ] Nodes show clear icon + text states (`Mastered`, `Active`, `Needs Review`, `Locked`, `Boss`) and auto-scroll to active node.
- [ ] Full-screen Session View with one beat per screen, animated progress bar, bottom feedback sheet, and re-queueing of missed items.
- [ ] Contextual `Ask Tutor why` sheet passes active concept/question context.
- [ ] 2-second End-of-Session Payoff screen animates XP and unlocks the next node.

### Phase 3 — Gamification Engine
- [ ] Additive SQLite tables created (`user_progress`, `daily_quests`, `xp_events`).
- [ ] XP awards, 3+ combo bonuses, level calculation, Daily XP Goal ring, Streak Freezes, and 3 Daily Quests work persistently across app restarts.
- [ ] Sound cues respect Settings toggle and `prefers-reduced-motion` is respected.

### Deferred to v2 (Explicitly Out of Scope for This Pass)
* Weekly narrative story chapters
* Seasonal events & limited cosmetics
* Social features (study buddies, cooperative quests, leaderboards)
* Cosmetic shop, companion outfits, deep avatar customization