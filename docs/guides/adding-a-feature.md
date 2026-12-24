# Adding a feature

This project is mid-migration to a feature-first layout. New work should prefer the target structure; when extending existing code, follow the existing location and avoid churny moves unrelated to the task.

## Where code lives

**Current (actual) locations**

- UI: `src/components/`, view-level composition in `src/App.tsx` and `src/app/`
- State: Zustand store in `src/store/useNoesisStore.ts` (and plugin store in `src/plugins/pluginStore.ts`)
- Domain/data access: `src/db/repositories/*.ts` (SQLite via `src/db/client.ts`)
- AI / engine / utilities: `src/ai/`, `src/engine/`, `src/utils/`, `src/hooks/`
- Tauri IPC wrappers: `src/services/tauri/*Ipc.ts` (shared `invokeCommand` in `src/services/tauri/invoke.ts`)
- Types: `src/types/domain.ts` (and nearby type modules)
- Styling: `src/index.css`, `src/styles/*.css`
- Tests: `tests/verify_*.ts` (Node-run scripts) and Rust tests under `src-tauri/src/`

**Target (migration direction, not fully moved yet)**

- `src/app/` �?" app shell, routing/composition, providers
- `src/features/<domain>/` �?" feature UI, hooks, service logic, feature-specific types/tests
- `src/shared/{ui,layout,hooks,lib,types,config,styles}/` �?" reusable, domain-agnostic pieces
- `src/infrastructure/{db,ai,tauri,plugins,vault}/` �?" adapters/integrations

Rule of thumb: if the code is reused across multiple domains, it belongs in `shared/` or an infrastructure adapter. If it is specific to one user-facing capability, keep it in that feature/domain module.

## Step-by-step

### 1. Define the domain surface

- Add/update domain types in `src/types/domain.ts` (or the feature's type module if you are working inside the target structure).
- Decide the persistence shape up front (repository function inputs/outputs, DB columns/rows).

### 2. Add data access (if persisted)

- Create or extend a repository in `src/db/repositories/`.
- Repositories use `getDb()` from `src/db/client.ts` and `db.select(...)` / `db.execute(...)`.
- Keep SQL and row-to-domain mapping in the repository; UI/components should not contain SQL.
- If the feature needs new tables/columns, add the schema change in the Tauri SQL migration path used by the app (see `src-tauri/` DB setup) and update any repository queries.

### 3. Add service / IPC boundary (if calling Rust)

- For backend work, follow [Adding a Tauri command](./adding-a-tauri-command.md).
- Expose a typed frontend wrapper in `src/services/tauri/<area>Ipc.ts` using `invokeCommand<T>(...)` from `src/services/tauri/invoke.ts`.
- Keep Tauri command names/arg mapping inside the IPC wrapper, not in components.

### 4. Add state/actions

- For global app state, extend `src/store/useNoesisStore.ts` (Zustand). Follow the existing pattern: typed state fields + async actions that call repositories/services, then `set(...)`.
- Keep side effects (toasts, refreshes, optimistic/local state updates) in the store action or a dedicated hook, not scattered across components.
- For local-only UI state, prefer a component/hook (`src/hooks/` or feature-local hook).

### 5. Build the UI

- Add components under `src/components/` (current convention) or `src/features/<domain>/` (target convention for new isolated features).
- Import with the `@/` alias when it improves clarity (`@/* -> src/*`), or follow the local file's existing import style.
- Wire the view in `src/App.tsx` (or the relevant app/feature entry). `App.tsx` owns top-level view switching, lazy loading, and modal wiring.
- If the feature is plugin-gated, check the plugin store/registry (`src/plugins/pluginStore.ts`, `src/plugins/registry.ts`) before rendering entry points.

### 6. Handle errors and loading states

- Repositories/services should throw meaningful errors; UI/store should surface them via the existing toast/error pattern (`toUserErrorMessage` / `store.showToast(...)`).
- Add loading/disabled states for async actions (see existing `is*Loading` / `*AbortController` patterns in the store).

### 7. Add tests

- Add a `tests/verify_<name>.ts` script for logic that can run under Node (`node --experimental-strip-types`).
- Prefer testing pure utilities/engine logic directly (import from `../src/...`).
- Register the script in `package.json` (`test:<name>` and include it in the `test` chain if it should run by default). See [Testing and release](./testing-and-release.md).

## Wiring checklist

- [ ] Types added/updated (`src/types/...`)
- [ ] Repository/service function added (no SQL in components)
- [ ] IPC wrapper added/updated if a Tauri command is involved
- [ ] Store action/state wired (or local hook) with error handling
- [ ] UI component wired into `App.tsx` / parent view / modal
- [ ] Plugin/feature flag gating considered (if applicable)
- [ ] Styles use existing tokens/breakpoints (`src/index.css`, `src/styles/`)
- [ ] `tests/verify_*.ts` added or updated; `npm run build` passes
- [ ] Docs updated when behavior/commands/config change
