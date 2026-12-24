# ADR 0001: Feature-First Structure and Incremental Modularization

- Status: Accepted (proposed for implementation)
- Date: 2026-04-10
- Scope: `src/` frontend (React + TypeScript + Zustand + Tauri)

## Context

Noesis is a Tauri desktop/mobile learning app (workspaces, curriculum trees, DAG concept graphs, lessons, quizzes, SM-2 flashcards, tutor chat, calendar, document vault, Excalidraw/Draw.io boards). The current frontend works, but the structure makes change risky and slow:

- **Monolithic shell/state:** `src/App.tsx` (~2.5k lines) owns routing-like view switching, boot/loading, workspace/curriculum loading, calendar/reminder polling, tutor thread state, plugin toggles, mobile/desktop branching, and modal orchestration. `src/store/useNoesisStore.ts` (~2.3k lines) owns most application state and actions in a single Zustand store.
- **Flat, large components:** `src/components/` mixes top-level views, canvas/rendering, sidebar pieces, mobile chrome, and modal-like surfaces in one folder (30+ files). Modal content is split between `src/components/modals/*` and `src/components/Modals.tsx` (a large prop-drilled switch).
- **Domain typing is partially modularized:** `src/types/` is split into `common.ts`, `workspace.ts`, `curriculum.ts`, `graph.ts`, `lesson.ts`, `flashcard.ts`, `quiz.ts` with a `domain.ts` barrel (`export * from ...`). New code is expected to prefer specific modules, but existing code still imports from the `./types/domain` barrel.
- **Platform behavior is explicit but scattered:** mobile/desktop differences are handled via `src/utils/platform.ts` (`isAndroidApp()`, `SHELL_BREAKPOINT`), media-query checks, and conditional UI/behavior in `App.tsx` (e.g. mobile menu/back handling, mini-agenda window gating).
- **Path alias exists but is not the organizing principle:** `tsconfig.json` and `vite.config.ts` already define `@/* -> src/*`; the codebase still uses mixed relative imports and a flat layout that does not reflect feature boundaries.

The pain is not a lack of types or modules; it is that ownership boundaries (feature, UI primitive, state slice, service) are not enforced by the folder structure.

## Decision

Adopt a **feature-first modular structure** with a thin app shell, slice-based Zustand state, a typed modal registry, and explicit dependency rules. Migrate incrementally (no big-bang rewrite).

### 1. Target top-level structure (under `src/`)

```text
src/
  app/                 # app bootstrap/shell only (entry wiring, providers, top-level layout)
  features/            # product features (vertical slices)
    workspace/
    curriculum/
    graph/
    lesson/
    quiz/
    flashcards/
    tutor/
    calendar/
    vault/
    settings/
    plugins/
    onboarding/
  components/          # shared, feature-agnostic UI only (primitives/composites)
    ui/
  store/               # Zustand store composition (slices) and store types
  lib/                 # shared non-UI utilities/helpers (pure, framework-agnostic where possible)
  services/            # external/system integrations (Tauri IPC, notifications, platform adapters)
  ai/                  # AI-facing services/prompts/parsing (kept, but imported via clear boundaries)
  db/                  # SQLite client/repositories (kept)
  engine/              # domain algorithms (mastery/SM-2/layout/DAG) (kept)
  types/               # shared cross-feature domain types (kept; no barrel-first imports)
  styles/              # global styles/tokens
  assets/
```

Notes:
- `engine/`, `db/`, `ai/` may remain as top-level technical domains because they already represent real boundaries; features consume them through narrow interfaces.
- `components/` becomes shared-only. Feature-specific components move under `features/<name>/components/`.

### 2. Dependency rules (enforced by convention; lintable later)

Allowed direction (higher may depend on lower):

`app -> features -> components/store/services/ai/db/engine/lib/types`

Rules:
- `components/ui` and `lib` MUST NOT import from `features/`, `store/` slices of a specific feature, `db/`, or `ai/`.
- `features/<a>` MUST NOT import from `features/<b>` internals. Cross-feature reuse goes through a feature's public `index.ts` (or a shared type/util) only when truly shared.
- `types/` contains shared domain contracts; feature-local types stay local unless reused across 2+ features.
- `db/` repositories expose data access; UI/components do not call SQLite directly.
- `services/` wraps platform/Tauri/browser APIs (notifications, window controls, calendar IPC). Features call services, not raw Tauri APIs, except at the app shell boundary when unavoidable.
- `engine/` remains pure/domain-focused (no React, no Tauri, no store).

### 3. Thin app shell

`src/app/` (and a slim `App.tsx`/route-shell) is responsible only for:
- bootstrapping providers and global error boundaries;
- selecting the active main view/layout shell;
- mounting feature entry components;
- wiring top-level platform lifecycle (e.g. Android back handling) via small adapters/hooks.

Business loading/orchestration logic moves into feature hooks/services (e.g. workspace loading, curriculum generation flow, calendar reminder polling).

### 4. Zustand slices

Replace the single monolithic store with a composed store:
- `store/createAppStore.ts` (or equivalent) composes typed slices.
- Slices are grouped by domain/feature concern (e.g. `workspaceSlice`, `graphSlice`, `lessonSlice`, `quizSlice`, `flashcardsSlice`, `tutorSlice`, `calendarSlice`, `uiSlice`).
- Shared store types live in `store/types.ts`; slices expose narrow action/state contracts.
- Cross-slice coordination uses explicit typed calls/selectors, not ad-hoc reach into unrelated state.

### 5. Typed modal registry

Replace the prop-drilled `ActiveModal` switch with a typed registry:
- A discriminated modal id/type map defines modal payloads (e.g. `settings: { tab?: ... }`, `diagnostic: { nodeId: string }`, `confirmDelete: { ... }`).
- `uiSlice` (or `app` UI state) holds `activeModal: ModalState | null` typed from the registry.
- A `ModalHost` renders the active modal by looking up a registry entry; modal components receive typed props/payload.
- This removes the need for `Modals.tsx` to own every modal prop.

### 6. Shared UI/lib separation and imports

- Shared presentational primitives go to `components/ui/` (buttons, dialogs, popups, form controls, motion wrappers used across features).
- Shared pure helpers go to `lib/` (formatting, parsing helpers, small generic utilities not tied to a domain engine).
- Use the `@/*` path alias for cross-folder imports. Relative imports are allowed within a feature/folder.
- Keep `@/*` aligned in both `tsconfig.json` and `vite.config.ts` (already present).

## Consequences

### Positive
- Clear ownership: a change to quizzes/lessons/calendar is localized to a feature folder + its slice/service.
- Smaller units: easier review, testing, and lazy loading boundaries.
- Typed modal payloads eliminate large optional prop surfaces.
- Store slices reduce accidental coupling and make state dependencies visible.
- Shared UI/lib boundaries prevent domain logic from leaking into primitives.

### Negative / Costs
- Migration touches imports widely; short-term churn and merge conflicts.
- Temporary duplication may appear while extracting slices/hooks.
- Requires discipline: without lint rules, boundaries can erode.
- Some cross-feature flows (workspace -> graph -> lesson -> quiz) need explicit contracts.

### Risks and mitigations
- **Behavior regressions during moves:** migrate by extraction, not rewrite; keep adapters stable; run existing `npm test`/targeted tests after each step.
- **Circular deps:** enforce one-way dependency direction; keep `types/engine/lib` low-level.
- **Mobile/desktop regressions:** centralize platform checks in `services/platform`/hooks and preserve existing `isAndroidApp()`/`SHELL_BREAKPOINT` semantics during moves.

## Migration plan

Incremental, PR-sized steps. Each step should leave the app runnable.

1. **Baseline & guardrails**
   - Confirm `@/*` alias usage; prefer `@/` for new cross-folder imports.
   - Add/record boundary rules (doc now; ESLint/import-boundary lint later).
   - Keep `domain.ts` barrel as a compatibility shim; stop adding new consumers.

2. **Carve shared UI/lib**
   - Move genuinely shared primitives into `components/ui/` (already partially present).
   - Move generic helpers into `lib/` (only when not domain-engine logic).
   - Update imports mechanically.

3. **Introduce typed modal registry (adapter-first)**
   - Define modal state/payload types.
   - Wrap existing `ActiveModal` union with a registry/host while keeping modal components working.
   - Move modal state control from ad-hoc props to store/ui slice + typed payloads.

4. **Extract Zustand slices from `useNoesisStore.ts`**
   - Start with low-risk slices (`ui`, `settings/preferences`, then feature slices).
   - Keep the existing store API as a facade during migration so callers do not change all at once.
   - Move side-effectful actions beside feature services where appropriate.

5. **Thin `App.tsx` into app shell**
   - Extract boot/data-loading effects into feature hooks (`useBoot`, `useWorkspaceLoader`, `useCalendarReminders`, etc.).
   - Extract view routing/layout selection into `app/` shell components.
   - Isolate mobile/desktop branching (Android back, mobile menu, mini-agenda window) into platform hooks/adapters.

6. **Feature-first moves (by vertical slice)**
   - Move graph/curriculum/lesson/quiz/flashcards/tutor/calendar/vault/settings UI + hooks into `features/*`.
   - Keep `db/` and `engine/` stable; change import paths only.
   - Move feature-specific modals into their feature folders; keep shared modal chrome in `components/ui/`.

7. **Type import cleanup**
   - Replace `@/types/domain` (barrel) imports with specific modules (`@/types/graph`, etc.) file-by-file.
   - Remove or de-emphasize the barrel once unused.

8. **Stabilize**
   - Run `npm test` and relevant manual desktop/mobile smoke flows (workspace create/load, graph, lesson, quiz, flashcards review, tutor, calendar reminder, vault).
   - Remove dead facades/compat code after consumers migrate.

## Non-goals (for this ADR)

- Rewriting domain logic (SM-2, mastery cascade, DAG layout) or changing DB schema.
- Changing product behavior/UX beyond what is required to preserve existing behavior during extraction.
- Introducing a new router/state library; Zustand remains the state solution.

## References (current code)

- `src/App.tsx` - app shell + orchestration monolith.
- `src/store/useNoesisStore.ts` - monolithic Zustand store; `ActiveModal` union.
- `src/components/Modals.tsx` - modal switch/prop hub.
- `src/components/modals/*` - modal implementations.
- `src/types/domain.ts` - domain barrel over split type modules.
- `src/utils/platform.ts` - `isAndroidApp()`, `SHELL_BREAKPOINT`.
- `tsconfig.json`, `vite.config.ts` - `@/*` path alias.
