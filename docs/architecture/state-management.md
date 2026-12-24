# State Management

This document describes the current Zustand store in Noesis and a practical path to decompose it.

## Current store

- **Store file:** [`../../src/store/useNoesisStore.ts`](../../src/store/useNoesisStore.ts) (single Zustand store, ~2380 LOC).
- **Related store:** [`../../src/plugins/pluginStore.ts`](../../src/plugins/pluginStore.ts) holds plugin enablement (`enabledPluginIds`) separately. The main store reads it directly via `usePluginStore.getState()` for flashcard gating.
- **Creation pattern:** one `create<NoesisState>((set, get) => { ... })` exporting `useNoesisStore`; no slices, no middleware.
- **Consumers:** many feature components call `useNoesisStore(...)` directly (see [frontend module map](./frontend-modules.md)).

## State shape (current)

`NoesisState` mixes domain entities, derived/cached view data, async workflow flags, and UI state in one interface.

| Area | Key state | Notes |
|---|---|---|
| Workspace/core entities | `workspaces`, `archivedWorkspaces`, `workspaceDeletionRevision`, `workspaceProgress`, `activeWorkspaceId`, `nodes`, `nodeIndex`, `edges`, `selectedNodeId` | `nodeIndex` is a derived `Map<string, number>` kept in sync on node-set updates for O(1) lookups. |
| Graph history | `undoStack`, `redoStack` (`GraphSnapshot[]`) | Snapshots hold `workspaceId`, `layoutMode`, cloned `nodes`/`edges`; history capped at 10 (`appendGraphSnapshot`). |
| Study data caches | `dueCards`, `documents`, `lessonPages` (`Map<nodeId, LessonPage[]>`), `flashcardCounts` | Per-workspace/node caches; some are cleared/reset on workspace selection. |
| Lesson generation workflow | `hydratingNodeIds`, `hydrationErrors`, `lessonRetryTargets`, `lessonGenerationStage` | Tracks per-node async work and retry target (`start/generateNext/generateMore/regeneratePage/regenerateLesson/importPdf`). |
| Curriculum generation workflow | `isGeneratingCurriculum`, `curriculumAbortController`, `curriculumProgress` | Top-level generation job with abort support. |
| Quiz/diagnostic workflow | `diagnosticQuestions`, `diagnosticConfig`, `diagnosticDraft`, `diagnosticScore`, `isLoadingDiagnostic`, `diagnosticProgress`, `diagnosticAbortController`, `isSubmittingDiagnostic`, `isConfiguringDiagnostic`, `diagnosticError`, `quizNodeIds`, `checkedQuizNodeIds` | Mixes loaded quiz data, draft, grading/submission, and availability cache. |
| Flashcard generation | `generatingFlashcardNodeIds` | Per-node generation guard. |
| UI shell | `activeModal`, `isTutorOpen`, `toastMessage`, `preferences` | `ActiveModal` is a string union (`settings/archive/vault/review/diagnostic/...`). |

## Action groups / responsibilities

The store owns both state transitions and side effects.

| Group | Representative actions | Responsibilities / side effects |
|---|---|---|
| App/workspace lifecycle | `initAppData`, `refreshWorkspaces`, `selectWorkspace`, `createManualWorkspace`, `generateNewCurriculum`, `cancelCurriculumGeneration`, `archiveWorkspace`, `setWorkspacePinned`, `restoreWorkspace`, `permanentlyDeleteWorkspace`, `reconcileDeletedWorkspaces` | Loads initial data, switches active workspace, resets workspace-scoped caches, generates/deletes curriculum, handles archive/restore/delete reconciliation. Calls workspace/graph/document/flashcard repos and AI curriculum service. |
| Graph editing/layout | `setCanvasLayoutMode`, `moveGraphNode`, `realignGraphGrid`, `addConceptNode`, `editConceptNode`, `archiveConceptNode`, `restoreArchivedConceptNode`, `permanentlyDeleteArchivedConceptNode`, `connectConceptNodes`, `disconnectConceptNodes`, `undoGraph`, `redoGraph` | Mutates graph locally + persists via graph/workspace repos, enforces DAG/connect rules (`canReach`), recomputes mastery/layout (`recomputeGraphState`, `computeSugiyamaLayout`), manages undo/redo snapshots. |
| Lesson workflow | `selectNode`, `retryLessonWork`, `startLessonGeneration`, `generateNextLessonPage`, `generateMoreLessonPage`, `regenerateLessonPage`, `regenerateNodeLesson`, `importLessonPdf` | Loads lesson pages/flashcard counts on selection, orchestrates outline/page generation, PDF import, page replacement, retry routing, and per-node stage/error state. Calls AI curriculum service, lesson page repo, vault ingest, and `serializeLessonGeneration()`. |
| Flashcards | `generateNodeFlashcards`, `generateFlashcardsForTopic`, `gradeDueCard`, `loadWorkspaceFlashcards`, `createFlashcard`, `editFlashcard`, `removeFlashcard` | Plugin-gated by `FLASHCARDS_PLUGIN_ID`; schedules reviews (SM-2), persists card CRUD/schedules, refreshes due queue with daily limit. |
| Quiz/diagnostic | `openDiagnosticForNode`, `configureDiagnosticForNode`, `cancelDiagnosticConfiguration`, `generateConfiguredDiagnostic`, `cancelDiagnosticGeneration`, `saveDiagnosticDraft`, `resetDiagnosticAttempt`, `submitDiagnostic`, `refreshNodeQuizAvailability`, `clearQuizAvailability` | Loads/saves quiz records and drafts, generates/grades questions, updates mastery on pass, schedules flashcards on pass, tracks grading/generation UI state. |
| Documents/UI/preferences | `refreshDocuments`, `removeDocument`, `setActiveModal`, `setTutorOpen`, `setPreferences`, `showToast` | Small UI mutations plus persistence (`saveUserPreferences`) and due-card refresh on preference change. |

## Data flow (actual)

```text
React component/hook
  -> useNoesisStore action(selector call site)
     -> read current state via get()
     -> optimistic/local state update via set() (sometimes)
     -> side effect:
        - DB repo (src/db/repositories/* via frontend SQLite client)
        - AI service (src/ai/*)
        - engine (src/engine/* pure computation)
        - plugin store (usePluginStore.getState())
        - vault ingest / utils
     -> normalize result and set() final state
  -> subscribed components re-render
```

Important characteristics:

- **No single data source boundary:** actions call repositories/services directly.
- **Mixed sync/async:** some actions return data (`createManualWorkspace` returns id indirectly via state patterns, `submitDiagnostic` returns score result, flashcard CRUD returns records), others only mutate state.
- **Concurrency guards are local:** examples include `workspaceSelectionGeneration` (stale workspace selection protection), `hydratingNodeIds`/`generatingFlashcardNodeIds` sets, and abort controllers for curriculum/diagnostic generation.
- **Derived state is manually maintained:** `nodeIndex`, `workspaceProgress`, due-card slicing by daily limit, and quiz availability sets are updated by action code.

## Problems (current)

- **God store:** domain state, UI state, workflow orchestration, persistence, and AI calls are coupled in one file.
- **Wide subscription risk:** components can accidentally subscribe to unrelated fields when selecting broadly; large action surface makes selector discipline inconsistent.
- **Side effects inside state transitions:** hard to unit test actions without DB/AI/plugin mocks; behavior is order-sensitive.
- **Duplicated invariants:** daily-review limiting, workspace-active reset, quiz-availability updates, and graph snapshot bookkeeping are repeated in multiple actions.
- **Cross-domain coupling:** lesson/quiz/flashcard flows mutate node status, due cards, toast, and caches in the same action.
- **Undo/redo scope is narrow but state is global:** graph snapshots only cover graph/layout; other mutations (lesson pages, quiz state) are not modeled as undoable.
- **Map/Set state ergonomics:** `Map`/`Set` are convenient internally but easy to misuse in React selectors (identity changes on every clone).

## Target slice decomposition plan

Keep `useNoesisStore` as a temporary facade during migration, but move ownership into slices/modules.

### Proposed slices

| Slice | Owner state | Owns actions | External deps |
|---|---|---|---|
| `workspaceSlice` | workspaces, archived/active ids, deletion revision, progress | init/refresh/select/create/archive/restore/delete/reconcile | `workspaceRepo`, `curriculumRepo`, `documentRepo` (for empty-state reload) |
| `graphSlice` | nodes, nodeIndex, edges, selectedNodeId, undo/redo, layout mode updates | node CRUD/connect/disconnect/move/realign/undo/redo/archive-restore node | `graphRepo`, `engine/*`, workspace slice (active workspace/layout) |
| `lessonSlice` | lessonPages, hydrating/generation stage/errors/retry targets | select-node lesson loading, start/generate/regenerate/import/retry | `lessonPageRepo`, `curriculumService`, `lessonGenerationQueue`, `vault/ingestService` |
| `quizSlice` | diagnostic/quiz state + availability caches | open/configure/generate/cancel/save/reset/submit quiz, availability refresh | `quizRepo`, `quizService`, `diagnosticQuiz` |
| `flashcardSlice` | dueCards, flashcardCounts, generatingFlashcardNodeIds, flashcard CRUD/review actions | due queue load/grade, node/topic generation, CRUD | `flashcardRepo`, `sm2Scheduler`, plugin gate, preferences |
| `documentSlice` | documents | refresh/remove | `documentRepo` |
| `uiSlice` | activeModal, isTutorOpen, toastMessage | modal/tutor/toast | `utils/errors` (toast normalization) |
| `preferencesSlice` | preferences | load/set/persist, side effects (due-card trimming) | `keyStore` |

### Ownership rules

- A slice owns **its state shape and state transitions**. Cross-slice writes happen only through explicit slice APIs (facade methods), not by reaching into another slice's internal helpers.
- **Persistence and AI calls move behind service functions** per domain (e.g. `lessonGenerationService`, `workspaceLifecycleService`) so slice actions orchestrate, not implement every low-level step.
- **Pure computations stay pure**: keep `engine/*` and data-shaping helpers outside slices.
- **Plugin gating** stays in flashcard/feature services (or a small gate helper), not scattered across UI.

### Selector rules (target)

- Select primitives/tuples, not whole store objects: `useNoesisStore((s) => s.activeWorkspaceId)`.
- For multiple values, use narrow selectors with `useShallow` (Zustand shallow comparator) or separate selectors.
- Do not return new objects/arrays/maps from selectors unless memoized; prefer selecting the `Map`/`Set` reference and then deriving in a memoized hook.
- Export named selectors/hooks per slice (e.g. `selectActiveWorkspace`, `useLessonStage(nodeId)`) so components do not encode store structure.
- Components should not subscribe to action-only bundles plus unrelated state; use action selectors (`(s) => s.selectWorkspace`) or static exports where safe.

### Safe migration plan

1. **Add selector hooks first (no behavior change).** Introduce `src/store/selectors/*` (or feature-local hooks) that wrap current store access; migrate components incrementally.
2. **Extract pure helpers/services.** Move repeated logic out of the store: review-limit calculation, workspace reset, quiz result merge/persist, lesson stage helpers, graph snapshot helpers. Keep store API stable.
3. **Split by slice files, keep one combined store.** Create slice creators (`createWorkspaceSlice`, etc.) and compose them in `useNoesisStore.ts` so existing imports continue to work.
4. **Move side effects to domain services.** Replace inline repo/AI orchestration with service calls returning normalized results; slices apply state transitions.
5. **Introduce facade actions during rename/move.** Keep old action names as wrappers until component migration is complete; remove wrappers last.
6. **Tighten tests around workflows before deep refactors.** Use existing script-style verifiers under `tests/verify_*.ts` and add focused tests for extracted pure helpers (graph snapshot/review-limit/quiz merge) before changing action wiring.
7. **Migrate high-churn UI first.** Start with `LessonReader`/quiz/graph surfaces that cause the most rerenders and have clear slice boundaries.

## Practical guardrails

- When adding new state, place it in a slice file (or a clearly marked section) and document its owner.
- Do not add new direct `invoke`/DB/AI calls inside React components; route through store actions or domain services.
- Keep cross-slice coordination explicit (e.g. "lesson generation completed" event-like action) to avoid hidden coupling.
- Preserve `workspaceSelectionGeneration`/abort/set guards when refactoring async flows; they prevent stale writes.
