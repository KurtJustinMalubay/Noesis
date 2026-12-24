# Noesis Docs

Short, practical documentation for the current Noesis codebase.

## How to use these docs

- Start with [Architecture Overview](./architecture/overview.md) for the runtime shape, boot flow, data flow, and major modules.
- Read [Frontend Modules](./architecture/frontend-modules.md) before moving code or adding features; it maps the current frontend and defines the target feature-first structure.
- Treat the code as the source of truth. When docs and code disagree, update the docs in the same change as the code.
- Prefer linking to concrete files (for example `src/App.tsx`, `src/store/useNoesisStore.ts`, `src-tauri/src/lib.rs`) when adding new notes.

## Index

- [Architecture Overview](./architecture/overview.md) — current app/runtime architecture, Tauri/DB/AI data flow, key modules, and known pain points.
- [Frontend Modules](./architecture/frontend-modules.md) — current frontend module map, target feature-first layout, dependency rules, naming conventions, and migration guidance.

## Scope

These docs describe the current implementation (Tauri v2 desktop/mobile app, React 19 + Vite 8 frontend, local SQLite, AI integrations). They are intentionally focused on architecture and module boundaries, not end-user product docs.
