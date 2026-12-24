# Adding a Tauri command

Tauri commands are Rust functions exposed to the React frontend through Tauri's IPC. The frontend must call them via a typed wrapper in `src/services/tauri/`.

## Current layout

- Rust command handlers: `src-tauri/src/commands/*.rs` (and some domain modules like `src-tauri/src/calendar.rs`, `src-tauri/src/drawio.rs`, `src-tauri/src/backup.rs`)
- Command module exports: `src-tauri/src/commands/mod.rs`
- Command registration: `src-tauri/src/lib.rs` (`app_invoke_handler!` macro + `tauri::Builder::default()...invoke_handler(...)`)
- Shared Rust error/result: `src-tauri/src/error.rs` (`AppError`, `AppResult<T>`)
- Frontend invoke wrapper: `src/services/tauri/invoke.ts`
- Frontend per-area IPC modules: `src/services/tauri/*Ipc.ts`
- Tauri capabilities/permissions: `src-tauri/capabilities/*.json`

## Step-by-step

### 1. Implement the Rust command

Add a function in the appropriate module (prefer `src-tauri/src/commands/<area>.rs` for command handlers).

```rust
use tauri::AppHandle;
use crate::error::AppResult;

#[tauri::command]
pub async fn my_command(app: AppHandle, some_arg: String) -> AppResult<String> {
    // Validate inputs early; return AppError::validation(...) for bad input.
    if some_arg.trim().is_empty() {
        return Err(crate::error::AppError::validation("some_arg is required"));
    }
    Ok(some_arg)
}
```

Conventions used in this codebase:

- Use `#[tauri::command]` (async when DB/IO is involved).
- Take `app: AppHandle` when you need DB access, app paths, or Tauri-managed state.
- Return `AppResult<T>` (`Result<T, AppError>`) for fallible commands. `AppError` serializes to a string message for the frontend.
- Use `get_app_sqlite_pool(&app).await?` for DB-backed commands (see `src-tauri/src/commands/workspace.rs`, `curriculum.rs`).
- Keep command handlers thin: validate/translate IPC args, then delegate to DB/service modules.

### 2. Export the module (if needed)

If you added a new file under `src-tauri/src/commands/`, export it from `src-tauri/src/commands/mod.rs`:

```rust
pub mod my_area;
```

If the command lives in an existing top-level module (e.g. `calendar.rs`), no `commands/mod.rs` change is needed.

### 3. Register the command in `lib.rs`

Add the command to the `app_invoke_handler!` macro in `src-tauri/src/lib.rs`:

```rust
app_invoke_handler! {
    // ...
    commands::my_area::my_command,
}
```

Notes:

- Commands in `src-tauri/src/commands/*` are referenced as `commands::<module>::<fn>`.
- Top-level modules are referenced by module path (e.g. `calendar::get_calendar_events`, `backup::create_local_backup`).
- Platform-gated commands use `#[cfg(...)]` and separate `invoke_handler!` branches (see the Android/non-Android Kokoro split in `lib.rs`). Keep the registration and the frontend call site platform-aware.

### 4. Check capabilities / permissions

Tauri v2 capabilities are in `src-tauri/capabilities/`:

- `default.json` �?" desktop `main` window (windows/macOS/linux)
- `android.json` �?" Android `main` window
- `mini-agenda.json` �?" mini agenda window

If your command requires a Tauri plugin permission (filesystem, dialog, notification, SQL, window, etc.), add the permission to the relevant capability file. Custom `#[tauri::command]` handlers do not need a plugin permission entry by themselves, but the underlying Tauri APIs/plugins they rely on might.

Also consider window scope: commands intended for a specific window should be exposed only to capabilities that include that window.

### 5. Add a typed frontend IPC wrapper

Create or extend `src/services/tauri/<area>Ipc.ts`:

```ts
import { invokeCommand } from "./invoke";

export function myCommand(someArg: string): Promise<string> {
  return invokeCommand<string>("my_command", { someArg });
}
```

Conventions:

- Command name string must match the Rust function name registered in `lib.rs` (`my_command`).
- Pass args as an object; keys should match Tauri's expected argument names. Tauri v2 maps JS camelCase to Rust snake_case params (this codebase uses camelCase on the JS side, e.g. `localSettingsJson` -> `local_settings_json`).
- Keep wrappers typed (`Promise<T>`) and return domain-shaped data.
- Prefer `invokeCommand` from `./invoke.ts` (typed wrapper around `@tauri-apps/api/core`). Some existing modules call `invoke` directly; do not add new direct-call patterns unless there is a reason.

### 6. Wire the frontend call

- Call the IPC wrapper from a store action, hook, or service (not directly from random components when the call is shared/stateful).
- Handle failures with the existing error/toast pattern (`toUserErrorMessage` / `store.showToast(...)`).
- For long-running commands, expose loading state and cancellation where appropriate.

## Error handling

- Rust: prefer `AppError::validation(...)` for bad input, `AppError::not_found(...)` for missing records, and propagate DB/IO errors as `AppError` (see `From<sqlx::Error>` in `src-tauri/src/error.rs`).
- Frontend: catch errors at the action boundary and show a user-facing message. Do not silently swallow failures except explicitly non-critical background refreshes (and comment why).

## Verification checklist

- [ ] Rust command compiles (`cargo test --manifest-path src-tauri/Cargo.toml` or at least `cargo check`)
- [ ] Command exported/registered in `commands/mod.rs` and/or `lib.rs` as required
- [ ] Capability updated if a plugin permission/window scope is needed
- [ ] Frontend IPC wrapper added with correct command name and arg keys
- [ ] UI/store handles loading/error states
- [ ] `npm run build` passes
