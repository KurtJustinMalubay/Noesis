# Backend Modules (Tauri / Rust)

This document maps the current Rust backend in `src-tauri/src` and how the frontend calls it.

## Runtime wiring

- **Entrypoint:** [`../../src-tauri/src/main.rs`](../../src-tauri/src/main.rs) calls `noesis_lib::run()`.
- **App builder / registration:** [`../../src-tauri/src/lib.rs`](../../src-tauri/src/lib.rs).
- **Registered Tauri plugins (all builds):** `tauri-plugin-fs`, `tauri-plugin-dialog`, `tauri-plugin-sql` (`Builder::new().build()`), `tauri-plugin-opener`, `tauri-plugin-notification`.
- **Desktop-only plugins (`#[cfg(desktop)]`):** `tauri-plugin-updater`, `tauri-plugin-process`.
- **Android-only plugins (`#[cfg(target_os = "android")]`):** `tauri-plugin-keyring-store` (service `Noesis AI Provider`) and `tauri-plugin-tts`.
- **Custom URI scheme:** `drawio://` is registered via `.register_uri_scheme_protocol("drawio", ...)` and served by `drawio::serve_asset`.

## Command registration map

Commands are registered in `lib.rs` with the `app_invoke_handler!` macro.

### Core commands (all targets)

| Module | Registered commands | Purpose |
|---|---|---|
| [`commands/system.rs`](../../src-tauri/src/commands/system.rs) | `greet` | Smoke/test command. |
| [`commands/maintenance.rs`](../../src-tauri/src/commands/maintenance.rs) | `clear_local_database_data` | Clears local data tables in a transaction (preserves schema). |
| [`calendar.rs`](../../src-tauri/src/calendar.rs) | `get_calendar_events`, `upsert_calendar_event`, `bulk_create_calendar_events`, `toggle_calendar_event`, `delete_calendar_event`, `toggle_mini_agenda_window`, `close_mini_agenda_window` | Calendar CRUD + mini-agenda window controls. |
| [`commands/workspace.rs`](../../src-tauri/src/commands/workspace.rs) | `save_generated_workspace`, `delete_generated_workspace`, `restore_workspace_graph_snapshot` | Workspace graph persistence/snapshot restore operations. |
| [`commands/curriculum.rs`](../../src-tauri/src/commands/curriculum.rs) | `create_curriculum_tree`, `delete_curriculum_tree_and_linked_workspaces`, `restore_curriculum_tree_graph` | Curriculum tree persistence/restore/delete operations. |
| [`ai/local_client.rs`](../../src-tauri/src/ai/local_client.rs) | `local_ai_request`, `local_ai_stream` | Native HTTP proxy for local/desktop AI requests and streaming. |
| [`store_distribution.rs`](../../src-tauri/src/store_distribution.rs) | `is_microsoft_store_install` | Detects Microsoft Store package identity (Windows). |
| [`drawio.rs`](../../src-tauri/src/drawio.rs) | `drawio_runtime_status`, `drawio_download_runtime` | Draw.io runtime install/status/download management. |
| [`secure_storage.rs`](../../src-tauri/src/secure_storage.rs) | `get_ai_credential`, `set_ai_credential` | Secure AI credential read/write (platform-specific backends). |
| [`backup.rs`](../../src-tauri/src/backup.rs) | `create_local_backup`, `inspect_local_backup`, `stage_local_backup_restore`, `get_pending_backup_settings`, `apply_pending_local_backup_restore`, `cancel_pending_local_backup_restore` | Local backup export/inspect/staged restore workflow. |

### Platform-conditional commands

| Condition | Module | Commands |
|---|---|---|
| `#[cfg(not(target_os = "android"))]` (desktop targets) | [`kokoro.rs`](../../src-tauri/src/kokoro.rs) | `kokoro_model_status`, `kokoro_download_model`, `kokoro_delete_models`, `kokoro_speak`, `kokoro_stop`, `kokoro_warmup` |
| `#[cfg(target_os = "android")]` | none extra | Android build registers only core commands (no Kokoro command set). |

`lib.rs` also conditionally compiles the Kokoro module itself (`#[cfg(not(target_os = "android"))] mod kokoro;`).

## Module responsibilities

### Command layer (`commands/*`)

- [`commands/mod.rs`](../../src-tauri/src/commands/mod.rs): exports command modules (`system`, `maintenance`, `workspace`, `curriculum`).
- [`commands/system.rs`](../../src-tauri/src/commands/system.rs): simple health/demo command.
- [`commands/workspace.rs`](../../src-tauri/src/commands/workspace.rs): thin async command wrappers that resolve SQLite pool via `get_app_sqlite_pool(&app)` and delegate to `db::workspace_repo`.
- [`commands/curriculum.rs`](../../src-tauri/src/commands/curriculum.rs): thin async wrappers delegating curriculum tree operations to `db::curriculum_repo`.
- [`commands/maintenance.rs`](../../src-tauri/src/commands/maintenance.rs): local data wipe (`DELETE FROM ...` over an ordered table list) inside a transaction with rollback-on-error; includes Rust tests for atomicity/schema preservation.

### DB layer (`db/*`)

- [`db/mod.rs`](../../src-tauri/src/db/mod.rs): shared DB access/helpers.
  - `get_sqlite_pool(app)` reads the Tauri SQL plugin managed pool (`DbInstances`) for `sqlite:noesis.db`.
  - `get_app_sqlite_pool(app)` maps missing pool to `AppError::not_found`.
  - `rollback_transaction(...)` standardizes rollback + error message composition.
  - `current_time_millis()` utility.
- [`db/workspace_repo.rs`](../../src-tauri/src/db/workspace_repo.rs): transactional workspace graph persistence.
  - `persist_generated_workspace(...)`: validates workspace/node/edge invariants, inserts workspace/nodes/edges (batched inserts).
  - `remove_generated_workspace(...)`: deletes workspace (cascade-based cleanup).
  - `restore_workspace_graph_snapshot_transaction(...)`: validates snapshot payload, replaces graph rows for a workspace, updates workspace layout mode.
- [`db/curriculum_repo.rs`](../../src-tauri/src/db/curriculum_repo.rs): transactional curriculum tree persistence.
  - `persist_curriculum_tree(...)`
  - `remove_curriculum_tree_and_linked_workspaces(...)` (returns affected workspace IDs)
  - `restore_curriculum_tree_graph_transaction(...)`

### Shared backend types/errors

- [`models.rs`](../../src-tauri/src/models.rs): IPC/DB DTOs (`LocalAiResponse`, generated workspace/node/edge records, curriculum tree records).
- [`error.rs`](../../src-tauri/src/error.rs): `AppError` enum (`Database`, `Validation`, `Network`, `NotFound`, `Internal`), `AppResult<T>`, `From<sqlx::Error>`, serde string serialization for command errors.

### Native/domain modules

- [`ai/local_client.rs`](../../src-tauri/src/ai/local_client.rs): HTTP client for local AI providers.
  - Validates URL/method/headers/body.
  - Blocks cloud provider hosts and remote/private-network targets (local/private-network guardrails).
  - `local_ai_request`: buffered request/response.
  - `local_ai_stream`: streaming request/response forwarding via Tauri `Channel<String>`.
- [`calendar.rs`](../../src-tauri/src/calendar.rs): calendar domain + window commands.
  - Owns calendar event validation/normalization and SQL queries against `calendar_events` (joins workspace/quiz metadata).
  - Emits `calendar:changed` after mutations.
  - Desktop-only mini agenda window creation/toggle (`WebviewWindowBuilder`, `AppHandle::get_webview_window`); mobile builds return explicit unsupported/no-op behavior as coded.
- [`backup.rs`](../../src-tauri/src/backup.rs): local backup archive creation/inspection/staged restore.
  - Works with app data files (`noesis.db`, local settings JSON).
  - Validates backup metadata/schema version and manages pending restore staging/apply/cancel flow used by frontend bootstrap.
- [`drawio.rs`](../../src-tauri/src/drawio.rs): Draw.io runtime lifecycle.
  - Downloads/verifies/installs runtime archive (`draw.war`) into app data.
  - Emits download progress events (`drawio:download-progress`).
  - Serves runtime assets through custom `drawio://` protocol with CSP and path/content validation.
- [`secure_storage.rs`](../../src-tauri/src/secure_storage.rs): AI credential storage.
  - Validates supported keys (`gemini-api-key`, `opencode-password`, selected `openai-api-key-*` presets).
  - Windows: keyring/Windows Credential Manager.
  - Android: `tauri-plugin-keyring-store`.
  - Other targets: returns explicit unsupported error.
- [`kokoro.rs`](../../src-tauri/src/kokoro.rs) (desktop only): local Kokoro TTS engine.
  - Model/voice asset status/download/delete/warmup.
  - Speech synthesis/playback commands (`kokoro_speak`, `kokoro_stop`) and progress events.
- [`store_distribution.rs`](../../src-tauri/src/store_distribution.rs): Windows Store install detection (`is_microsoft_store_install`); non-Windows returns `false`.

## Frontend IPC mapping conventions

### Wrapper boundary

- **Single invoke wrapper:** [`../../src/services/tauri/invoke.ts`](../../src/services/tauri/invoke.ts) exports typed `invokeCommand<T>(command, args?)` around `@tauri-apps/api/core` `invoke`.
- **Domain IPC wrappers:** [`../../src/services/tauri/`](../../src/services/tauri) contains command-specific adapters (`aiIpc.ts`, `backupIpc.ts`, `calendarIpc.ts`, `credentialIpc.ts`, `drawioIpc.ts`, `kokoroIpc.ts`, `appIpc.ts`).
- **Direct plugin APIs (not command IPC):** some features use Tauri plugins directly (e.g. SQL plugin in `src/db/client.ts`, FS/dialog/opener/notification/tts/window/event APIs in feature code).

### Naming/shape conventions (observed)

- Rust command names are `snake_case` strings (e.g. `save_generated_workspace`).
- Frontend passes camelCase argument keys matching Rust parameter names in Tauri command signatures (Tauri argument mapping), e.g. `{ workspaceId }`, `{ localSettingsJson }`, `{ expectedSchemaVersion }`.
- Domain wrappers expose typed TS functions and return domain-specific payloads (e.g. `DrawioRuntimeStatus`, `KokoroStatus`, `LocalAiProxyResponse`).
- Some wrappers add platform guards before invoking (`credentialIpc.ts` checks `isTauri()`), while others are thin pass-throughs.

### Current call-site patterns

- **Repo-mediated command calls (common for transactional DB ops):**
  - [`../../src/db/repositories/curriculumRepo.ts`](../../src/db/repositories/curriculumRepo.ts) -> `save_generated_workspace`, `delete_generated_workspace`
  - [`../../src/db/repositories/graphRepo.ts`](../../src/db/repositories/graphRepo.ts) -> `restore_workspace_graph_snapshot`
  - [`../../src/db/repositories/curriculumTreeRepo.ts`](../../src/db/repositories/curriculumTreeRepo.ts) -> `create_curriculum_tree`, `delete_curriculum_tree_and_linked_workspaces`, `restore_curriculum_tree_graph`
  - [`../../src/db/repositories/calendarRepo.ts`](../../src/db/repositories/calendarRepo.ts) -> calendar CRUD commands via `invokeCommand`
- **Service-wrapper calls (common for native/platform features):** AI proxy, backup restore/bootstrap, drawio runtime, credentials, Kokoro TTS, app distribution check, mini-agenda window toggles.
- **Mixed access model:** many reads/writes still go directly to SQLite from the frontend via `@tauri-apps/plugin-sql` repositories; Rust commands are used for selected atomic/multi-step/native workflows. Keep schema and behavior aligned across both paths (see [Architecture Overview](./overview.md)).

## Platform behavior summary

- **Windows:** secure credential storage supported; Store install detection active; Draw.io base URL uses `http://drawio.localhost` (same as Android branch in code).
- **Android:** keyring-store + TTS plugins enabled; secure credential storage supported via keyring store; Kokoro Rust module/commands are not compiled.
- **Desktop (non-Android):** Kokoro commands available; updater/process plugins enabled.
- **Non-Windows / unsupported secure-storage targets:** `store_distribution` returns `false`; secure credential commands return explicit "not supported" errors.

## When adding/changing a backend command

1. Implement the command in `commands/*` or a domain module and keep validation/error mapping in Rust (`AppError`/clear `Result` errors).
2. Register it in [`lib.rs`](../../src-tauri/src/lib.rs) (and gate by `cfg` if platform-specific).
3. Add/update a typed frontend wrapper in `src/services/tauri/*` or a repo method (pick one boundary; avoid ad-hoc `invoke` calls in components).
4. If the command touches DB schema/behavior also used by frontend SQL repos, update TS migrations/repos and Rust logic together.
5. Add/adjust tests where practical (Rust unit tests for command modules/repos like `commands/maintenance.rs`; TS script verifiers under `tests/verify_*.ts` for frontend flows).
