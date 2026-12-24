# Architecture Overview

## Stack (current)

- **App shell:** Tauri v2 (`src-tauri/`, Tauri plugins for SQL/fs/dialog/opener/notification/updater/process/keyring/tts depending on target).
- **Frontend:** React 19 + TypeScript (strict) + Vite 8 + Zustand + Tailwind.
- **Routing:** no router library; main view switching is stateful in `src/App.tsx` (`mainView` values such as `dashboard`, `calendar`, `curriculum`, `excalidraw`, `graph`).
- **Storage:** local SQLite (`sqlite:noesis.db`) accessed from frontend via `@tauri-apps/plugin-sql` and also from Rust for command-side operations.
- **Path alias:** `@/* -> src/*` (configured in `tsconfig.json` and `vite.config.ts`).

## Runtime boot flow

1. `src/main.tsx` loads global styles (`katex`, `index.css`) and calls `startApp()`.
2. `src/app/startApp.tsx` bootstraps startup:
   - Locates `#root` (hard error if missing).
   - If running in Tauri (`isTauri()`), checks for pending local backup restore settings (`getPendingBackupSettings(CURRENT_SCHEMA_VERSION)`).
   - If pending settings exist, applies them locally (`applyLocalSettingsBackup`).
   - Applies pending local backup restore (`applyPendingLocalBackupRestore(CURRENT_SCHEMA_VERSION)`).
   - Lazily imports `../App` and `../components/AppErrorBoundary` in parallel, then renders `<App />` inside `<AppErrorBoundary>` and `React.StrictMode`.
   - On bootstrap failure, renders `BackupRestoreStartupError` with retry/cancel-restore actions (no app mount).
3. `src/App.tsx` becomes the runtime orchestrator (view state, platform handlers, plugin/view gating, modal/tutor/lesson flows, data loading).
4. Frontend DB access is initialized lazily via `src/db/client.ts#getDb()`: loads `sqlite:noesis.db`, runs migrations (`src/db/migrations.ts`, `CURRENT_SCHEMA_VERSION = 19`, WAL/foreign keys/pragmas), performs `PRAGMA quick_check(1)`, then caches the DB instance.

## Frontend layers

| Layer | Current location | Responsibility |
|---|---|---|
| Entry/bootstrap | `src/main.tsx`, `src/app/startApp.tsx` | Startup, backup-restore gate, lazy app load, fatal startup UI. |
| App shell/orchestration | `src/App.tsx` | Stateful view routing, global UI composition, platform/window/back-button handlers, cross-feature orchestration. |
| State/store | `src/store/useNoesisStore.ts`, `src/plugins/pluginStore.ts` | Global Zustand state; workspace/graph/lesson/quiz/flashcard flows; many DB/AI side effects. |
| Feature/UI components | `src/components/*` (large feature components + `ui/*`) | Views and interaction surfaces (graph, dashboard, curriculum, lesson reader, tutor, quiz, calendar, settings/modals, Excalidraw). |
| Domain/services/utils | `src/ai/*`, `src/db/*`, `src/services/tauri/*`, `src/engine/*`, `src/vault/*`, `src/plugins/*`, `src/calendar/*`, `src/utils/*` | AI orchestration/parsing, persistence repos, Tauri IPC wrappers, learning/graph engines, plugin/calendar utilities. |
| Types/styles | `src/types/*` (barrel + domain files), `src/index.css`, `src/styles/*` | Shared domain types and global/mobile styling. |

Notes:
- `src/App.tsx` is a god module (~2532 LOC) and owns routing + platform behavior + domain orchestration.
- `src/store/useNoesisStore.ts` is a monolithic store (~2276 LOC) mixing state, persistence, AI calls, and engine updates.
- Large UI modules include `DagCanvas`, `TutorDrawer`, `QuizArena`, `LessonReader`, `WorkspaceSidebar`, `StudyCalendarView`, `DashboardView`, `CurriculumTreeDagView`, `ExcalidrawWorkspace`, `SettingsModal`, and `Modals` (dispatcher, prop-drilled).

## Backend layers (Tauri / Rust)

| Layer | Current location | Responsibility |
|---|---|---|
| App wiring | `src-tauri/src/lib.rs`, `src-tauri/src/main.rs` | Tauri builder setup, plugin registration, invoke handler registration, drawio URI scheme. |
| Command surface | `src-tauri/src/commands/*` (`system`, `maintenance`, `workspace`, `curriculum`) + top-level command modules | IPC-exposed operations callable from frontend. |
| DB (Rust side) | `src-tauri/src/db/*` (`mod.rs`, `workspace_repo.rs`, `curriculum_repo.rs`) | SQLite pool/access and command-side persistence helpers. |
| Native/domain services | `src-tauri/src/{ai,calendar,drawio,backup,kokoro,secure_storage,store_distribution}.rs` | Local AI request/stream, calendar operations/window control, drawio runtime/assets, backup/restore, TTS (Kokoro), secure credential storage, store-distribution checks. |
| Shared models/errors | `src-tauri/src/models.rs`, `src-tauri/src/error.rs` | Shared Rust data/error types. |

`lib.rs` registers commands via `tauri::generate_handler!` (core commands plus platform-conditional Kokoro commands on non-Android targets) and mounts `drawio://` asset serving.

## Data flow

### 1) UI -> state -> persistence/IPC

- React components call Zustand actions (`useNoesisStore`) or local handlers in `App.tsx`.
- Store/actions read/write local SQLite through frontend repositories (`src/db/repositories/*`) using `getDb()` (`@tauri-apps/plugin-sql`).
- For native/atomic/multi-step operations, frontend calls Tauri IPC wrappers in `src/services/tauri/*` (`invoke(...)`), which dispatch to registered Rust commands.

### 2) SQLite data (dual access paths)

- **Frontend-direct SQL path:** most repository CRUD/query logic runs in TS via `src/db/client.ts` + `src/db/migrations.ts` + `src/db/repositories/*`.
- **Rust command path:** selected operations run in Rust (`commands/*`, `db/*`, `calendar.rs`, `backup.rs`, etc.) for native integration or coordinated workflows.
- Because both paths exist, schema/behavior changes must be kept consistent across TS repos, migrations, and Rust command/repo code.

### 3) AI flow

- Frontend AI orchestration lives in `src/ai/*` (curriculum/lesson/quiz generation, parsing/repair, token/usage tracking, preferences/credentials).
- Local AI requests/streaming bridge through Tauri commands (`ai::local_client::local_ai_request`, `ai::local_client::local_ai_stream`) exposed in `lib.rs`; frontend listens/invokes via Tauri IPC/event patterns.
- Credentials/preferences integrate with secure storage commands (`secure_storage.rs`) and frontend key/usage modules.

### 4) Platform/native integrations

- Window/app lifecycle: Tauri window/app APIs (`App.tsx` uses back-button/close/fullscreen flows).
- Notifications/calendar/drawio/kokoro/backup: frontend IPC wrappers in `src/services/tauri/*` call corresponding Rust modules.
- Drawio runtime assets are served via the custom `drawio://` protocol registered in `lib.rs`.

## Key modules (quick reference)

| Area | Module | Why it matters |
|---|---|---|
| Bootstrap | `src/main.tsx`, `src/app/startApp.tsx` | Startup sequence and backup-restore safety gate. |
| App orchestration | `src/App.tsx` | Central view/state orchestration (god module). |
| Global state | `src/store/useNoesisStore.ts` | Main business state machine + side effects (god module). |
| Frontend DB | `src/db/client.ts`, `src/db/migrations.ts`, `src/db/repositories/*` | Schema init/migrations and most data access. |
| Tauri IPC (frontend) | `src/services/tauri/*` | Typed(ish) invoke wrappers; boundary to Rust commands. |
| AI | `src/ai/*` | Generation/parsing/usage/credential/preferences logic. |
| Engines | `src/engine/*` | DAG/layout/mastery/spaced-repetition logic. |
| Backend wiring | `src-tauri/src/lib.rs` | Command/plugin registration and runtime surfaces. |
| Backend commands/services | `src-tauri/src/commands/*`, `src-tauri/src/{ai,backup,calendar,drawio,kokoro,secure_storage}.rs` | Native capabilities and command implementations. |

## Known pain points (current)

- **God modules:** `src/App.tsx` and `src/store/useNoesisStore.ts` concentrate too many responsibilities (routing, orchestration, persistence, AI, UI state).
- **Prop drilling / large dispatchers:** `Modals` and other large components coordinate many concerns through broad prop surfaces.
- **Large component/CSS surface area:** several feature components are very large; `src/index.css` is also large (~2216 LOC), increasing change risk.
- **Mixed side effects in store:** domain state transitions and I/O side effects are tightly coupled, making testing and refactors harder.
- **Dual persistence paths:** frontend SQL repositories and Rust command-side DB logic both exist; easy to create behavior drift if not updated together.
- **Stateful view routing in one file:** simple but centralizes navigation concerns in `App.tsx`; feature boundaries are harder to enforce.
- **Script/test sprawl:** `package.json` contains many manual verification scripts and a long aggregated `test` command, which is explicit but noisy to maintain.
