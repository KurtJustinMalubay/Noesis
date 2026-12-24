# Frontend Modules

This document maps the current frontend structure and defines a practical target structure for incremental refactors.

## Current module map (as implemented)

### Entry / app shell

- `src/main.tsx` — browser entry; loads styles and starts bootstrap.
- `src/app/startApp.tsx` — startup/bootstrap gate (Tauri backup restore check/apply, lazy load app).
- `src/App.tsx` — main orchestrator (stateful view switching, platform handlers, feature wiring, modal/tutor flows).

### State

- `src/store/useNoesisStore.ts` — monolithic Zustand store (workspace/graph/lesson/quiz/flashcard state + DB/AI/engine side effects).
- `src/plugins/pluginStore.ts` — plugin enablement/state.

### UI components

- `src/components/` — feature and view components (large files):
  - graph/canvas: `DagCanvas.tsx`, `CurriculumTreeDagView.tsx`
  - learning flows: `LessonReader.tsx`, `QuizArena.tsx`, `TutorDrawer.tsx`
  - app views: `DashboardView.tsx`, `StudyCalendarView.tsx`, `WorkspaceSidebar.tsx`
  - workspace/tools: `ExcalidrawWorkspace.tsx`, `SettingsModal.tsx`, `Modals.tsx` (dispatcher)
  - support/UI: `AppErrorBoundary.tsx`, `BootSplash.tsx`, `MobileAppHeader.tsx`, `FloatingProgressHeader.tsx`, etc.
- `src/components/ui/` — reusable UI primitives/render helpers (`Dialog`, `PopupRoot`, `RichContent`, `CodeEditor`, etc.).

### Domain / infrastructure helpers (frontend)

- `src/ai/` — AI clients/services, prompt/response parsing, usage/preferences/credential helpers.
- `src/db/` — frontend DB client, migrations, write queue, repositories (`db/repositories/*`).
- `src/services/tauri/` — Tauri `invoke` wrappers (backup, calendar, credentials, drawio, kokoro, app/workspace IPC).
- `src/engine/` — graph/layout/mastery/spaced-repetition logic.
- `src/vault/` — vault-related frontend logic.
- `src/plugins/` — plugin registry/store/helpers.
- `src/calendar/` — calendar domain utilities/types/reminders.
- `src/utils/` — generic utilities (platform, errors, motion, lesson parsing, etc.).
- `src/types/` — domain type modules + barrel (`common`, `workspace`, `curriculum`, `graph`, `lesson`, `flashcard`, `quiz`).

### Styling

- `src/index.css` — global styles (large).
- `src/styles/mobile-header.css` — mobile header styles.
- Tailwind config in project root (`tailwind.config.js`, `postcss.config.js`).

## Target feature-first structure (incremental)

The codebase is not fully migrated yet. New/refactored code should move toward this shape:

```text
src/
  app/                 # bootstrap, app shell, providers, top-level composition
  features/
    workspace/
    graph/
    lesson/
    quiz/
    tutor/
    calendar/
    curriculum/
    settings/
    plugins/
  shared/
    ui/                # reusable presentational primitives
    lib/               # generic utilities (non-domain-specific)
    types/             # shared cross-feature types
    hooks/             # reusable hooks (no feature-specific I/O)
  infrastructure/
    db/                # sqlite client/migrations/repositories
    tauri/             # invoke wrappers / platform adapters
    ai/                # AI transport + orchestration services
    storage/           # local settings/backup adapters
```

### Placement rules (practical)

- **`app/`** may compose features and wire global providers/shell state.
- **`features/<name>/`** owns feature UI, feature hooks/state adapters, and feature-specific orchestration.
- **`shared/`** holds reusable code with no feature ownership and no direct platform bootstrapping.
- **`infrastructure/`** holds external-system adapters (SQLite, Tauri IPC, AI transport, filesystem/native integrations).

## Dependency direction rules

Use this direction for new code and refactors:

`app -> features -> shared -> infrastructure`

More explicitly:

- `app` can import from `features`, `shared`, and `infrastructure` (composition/wiring only).
- `features` can import from `shared` and `infrastructure`.
- `shared` can import from `infrastructure` only when the module is explicitly an adapter boundary; prefer `shared` staying infrastructure-agnostic.
- `infrastructure` must not import from `features` or `app`.

### Additional guardrails

- No feature-to-feature deep imports (e.g. `features/quiz` importing internals of `features/lesson`). Expose a small public API from each feature when cross-feature reuse is real.
- Do not add new side effects to random UI components when an existing store/service/repository owns that concern.
- Keep Tauri `invoke` calls inside `src/services/tauri/*` (or future `infrastructure/tauri/*`), not scattered across components.
- Keep SQL access inside `src/db/repositories/*` / DB layer, not inside UI components.
- Keep domain logic (mastery, DAG, scheduling, parsing rules) in `engine/`/domain modules, not duplicated in views.

## Naming conventions

- **Components:** `PascalCase.tsx` (`LessonReader.tsx`, `WorkspaceSidebar.tsx`).
- **Hooks:** `useX.ts` / `useX.tsx` (prefix `use`).
- **Zustand stores:** `use<Name>Store.ts`.
- **Repositories/services/util modules:** `camelCase.ts` with role suffix where helpful (`workspaceRepo.ts`, `calendarIpc.ts`, `lessonPages.ts`).
- **Types:** domain-grouped files in `src/types/*` and exported via `src/types/index.ts` (barrel).
- **Tests/scripts:** keep descriptive verification names (`verify_*.ts`) until migrated to a formal test runner layout.

## Migration guidance (safe, incremental)

1. **Do not big-bang move everything.** Migrate by feature slice while keeping behavior stable.
2. **Start with boundaries, not file moves:**
   - extract Tauri calls behind `services/tauri/*` (already the pattern)
   - extract DB access behind repositories
   - extract pure domain logic into `engine/`/`utils`/feature domain modules
3. **Carve slices out of god modules:**
   - from `src/App.tsx`: view-routing state, platform/window handlers, modal orchestration, feature-specific loaders
   - from `src/store/useNoesisStore.ts`: feature-scoped stores/services (workspace, graph, lesson, quiz, flashcards) while preserving action semantics
4. **Create feature facades first** (index/public module) so imports can switch without deep path churn.
5. **Move files only after imports are stable** and the feature boundary is clear; update imports using the `@/*` alias consistently.
6. **Keep dual-path persistence in sync** when touching data flows (frontend `src/db/*` + Rust `src-tauri/src/db/*`/commands).
7. **Document each migrated slice** (what moved, what remains, known follow-ups) in the relevant docs.

## Near-term refactor priorities (frontend)

- Split `src/App.tsx` into app shell + view controllers (dashboard/graph/curriculum/calendar/excalidraw).
- Break `src/store/useNoesisStore.ts` into feature stores/services with shared cross-cutting types.
- Reduce `Modals.tsx` prop surface by moving modal state closer to feature owners.
- Isolate large feature components (`DagCanvas`, `LessonReader`, `TutorDrawer`, `QuizArena`) behind feature folders with local subcomponents/hooks.
