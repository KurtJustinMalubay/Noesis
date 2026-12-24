# Noesis Glossary

Product, domain, and codebase terms used in Noesis. Definitions are grounded in the current implementation (`src/types/*`, `src/store/*`, `src/db/*`, `src/engine/*`).

## Product / domain

### Workspace
A top-level study space for a subject/domain. Backed by `Workspace` (`src/types/workspace.ts`): `id`, `title`, `root_domain`, `layout_mode`, timestamps, `archived_at`, `pinned_at`. A workspace owns a concept graph (`GraphNode`/`GraphEdge`), flashcards, documents, and related tutor/quiz state.

### Curriculum Tree
A pre-workspace curriculum plan/structure that can be generated and later linked to a workspace. Backed by `CurriculumTree` (`src/types/curriculum.ts`) with `title`, `layout_mode`, timestamps, archive/pin fields. Its structure is stored as `CurriculumTreeNode` + `CurriculumTreeEdge` rows.

### Curriculum Tree Node
A node in a curriculum tree (`CurriculumTreeNode`). Represents a planned topic with `title`, `summary_hint`, `group_title`, `layer_index`, canvas position (`pos_x`, `pos_y`), and optional `workspace_id` link when connected to a workspace concept.

### Concept (Graph Node)
A learnable concept inside a workspace graph. Backed by `GraphNode` (`src/types/graph.ts`). Key fields: `title`, `summary_hint`, `status`, `mastery_score`, `in_degree_unmastered`, `layer_index`, canvas position, `is_hydrated`, lesson payload (`lesson_markdown`, `mermaid_diagram`, `lesson_outline_json`, `quiz_blueprint_json`), `source_citations`, archive/update timestamps.

### Graph Edge
A directed dependency between concepts in a workspace (`GraphEdge`: `workspace_id`, `source_id`, `target_id`). An edge means the source concept is a prerequisite/input to the target concept.

### Node Status
The learning state of a graph node (`NodeStatus` in `src/types/common.ts`):
- `locked` - prerequisites not satisfied.
- `unlocked` - available to study.
- `in_progress` - study started / active.
- `mastered` - mastery threshold met.

### Mastery
A node's learning progress signal. `GraphNode.mastery_score` is numeric; mastery transitions/cascades are computed by the engine (`src/engine/masteryCascade.ts`) using dependency state and the configured pass/mastery threshold.

### Mastery Pass Threshold
User preference (`UserPreferences.masteryPassThreshold`) used to decide whether quiz performance is sufficient to pass/master a concept and trigger cascade updates.

### SM-2 (Spaced Repetition)
The scheduling algorithm used for flashcard reviews (`src/engine/sm2Scheduler.ts`). Review grades produce the next interval/ease/repetition state (`ease_factor`, `interval_days`, `repetitions`, `next_review_at` on `Flashcard`).

### Canvas Layout Mode
How graph/tree nodes are positioned (`CanvasLayoutMode` in `src/types/common.ts`): `auto` (layout computed, e.g. Sugiyama/layout engine) or `free` (manual positioning persisted via node coordinates).

### Lesson
The learning content for a concept node. Stored on the node (`lesson_markdown`, `mermaid_diagram`, citations) and/or as paged lesson content (`LessonPage` rows).

### Lesson Page
A single generated/readable lesson page (`LessonPage` in `src/types/lesson.ts`): `node_id`, `page_index`, `title`, `markdown`, optional `mermaid_diagram`, `created_at`.

### Lesson Outline
The planned structure for a lesson (`LessonOutline`): overall `summary` and ordered `pages` (`LessonOutlinePage` with `title` + `summary`). Stored as JSON on the node (`lesson_outline_json`) and used to guide page generation.

### Quiz
An assessment for a concept. Quiz generation uses a `QuizGenerationConfig` (formats, count, language, difficulty mode) and may use a node's `LessonQuizBlueprint` (`recommendedFormats`, `diagramFocus`).

### Quiz Question / Draft / Record
- `QuizQuestion`: a typed question (`mcq`, `true_false`, `multi_select`, `fill_blank`, `matching`, `ordering`, `open_ended`, `diagram`, `coding`) with answer/rubric/metadata.
- `QuizDraft`: in-progress attempt state (answers, current index, language choices, grading results/score).
- `QuizRecord`: persisted quiz payload (questions, config, draft, score).

### Flashcard
A spaced-repetition card tied to a concept (`Flashcard` in `src/types/flashcard.ts`): `front`, `back`, SM-2 scheduling fields (`ease_factor`, `interval_days`, `repetitions`, `next_review_at`).

### Due Flashcard / Review
A flashcard whose `next_review_at` is due for review. The store loads due cards (`DueFlashcard`) and grades reviews through the SM-2 scheduler; review counts are tracked in user preferences/usage stats.

### Tutor Thread
A persisted chat thread for AI tutoring (`TutorThread` in `src/db/repositories/tutorRepo.ts`). May be scoped to a workspace and/or concept (`workspace_id`, `node_id`), includes `title`, pin/update timestamps, rolling summary, summary cursor, and optional `lessonContext`.

### Tutor Message
A message in a tutor thread (`TutorMessage`): role, content, optional attached lesson title, citations, timestamps. Used by the Tutor Drawer/UI.

### Vault / Document
The document vault stores user-imported/stored source documents (`StoredDocument` in `src/db/repositories/documentRepo.ts`) that can be searched and used as curriculum/lesson context. "Vault" is the UI surface; "Document" is the stored record.

### Plugin
An optional built-in feature toggle (`src/plugins/registry.ts`). Built-ins include Excalidraw, Flashcards, Kokoro TTS, AI Usage, Study Calendar, and Draw.io. Plugin enablement gates UI/behavior while underlying data may remain (e.g. flashcards data is kept when plugin is disabled).

### Board (Plugin Board)
A persisted Excalidraw/Draw.io board record managed by plugin board repositories (`src/db/repositories/pluginBoardRepo.ts`), scoped for workspace/concept study workflows.

## App / codebase

### Main View (`MainView`)
The top-level app view state in `App.tsx`: `"dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar"`. It controls which primary surface is rendered.

### Dashboard
The home/overview view showing workspace/curriculum progress and study summaries (data from `db/repositories/dashboardRepo.ts`, rendered by `DashboardView`).

### Modal
A blocking/overlay UI flow managed by app state. Currently represented by the `ActiveModal` union in `src/store/useNoesisStore.ts` and rendered by `src/components/Modals.tsx` (plus `QuizArena` for diagnostic quiz).

### Active Modal
The current modal identifier in store state (`activeModal: ActiveModal`). Values include `none`, `settings`, `archive`, `vault`, `review`, `diagnostic`, `completion`, `new_workspace`, `profile`, `quick_setup`, `privacy`.

### App Shell
The top-level application composition (currently `src/App.tsx`): initializes DB/preferences/plugins, owns global view state, loads data, handles platform lifecycle, and mounts major views/modals.

### Store / Zustand Slice (target)
Current state is a single Zustand store (`useNoesisStore`). The target architecture splits state/actions into typed slices (by feature/domain concern) composed into one store.

### Domain Barrel
`src/types/domain.ts`, a re-export barrel over specific type modules. It exists for migration compatibility; new code should prefer importing from specific `src/types/<module>.ts` files.

### Path Alias (`@/*`)
TypeScript/Vite import alias mapping `@/*` to `src/*` (configured in `tsconfig.json` and `vite.config.ts`). Used for stable cross-folder imports.

### Mobile/Desktop Adaptation
Platform-specific behavior controlled by runtime checks and responsive UI. Examples: `isAndroidApp()` (`src/utils/platform.ts`) for Tauri Android, `SHELL_BREAKPOINT` (760px) for shell layout decisions, mobile menu/back-handler logic, and desktop-only mini-agenda window behavior.
