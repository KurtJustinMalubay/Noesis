import {
  generateLessonMaterial,
  hydrateNodeContent,
} from "../../ai/curriculumService";
import { serializeLessonGeneration } from "../../ai/lessonGenerationQueue";
import {
  getDueFlashcards,
  getNodeFlashcards,
} from "../../db/repositories/flashcardRepo";
import {
  hydrateNodeBatch,
  updateNodeLessonContent,
} from "../../db/repositories/graphRepo";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type LessonSlice = Pick<
  NoesisState,
  | "hydratingNodeIds"
  | "hydrationErrors"
  | "lessonRetryTargets"
  | "lessonGenerationStage"
  | "lessonPages"
  | "selectNode"
  | "regenerateNodeLesson"
  | "retryLessonWork"
  | "startLessonGeneration"
  | "generateNextLessonPage"
  | "generateMoreLessonPage"
  | "importLessonPdf"
  | "regenerateLessonPage"
> & {
  // Present in the live store implementation (used by lesson generation progress UI).
  lessonGenerationText: Map<string, any>;
};

export const createLessonSlice = (set: SetState, get: GetState): LessonSlice => ({
  hydratingNodeIds: new Set(),
  hydrationErrors: new Map(),
  lessonRetryTargets: new Map(),
  lessonGenerationStage: new Map(),
  lessonPages: new Map(),
  lessonGenerationText: new Map(),

  selectNode: async (nodeId: string | null) => {
    if (!nodeId) {
      set({ selectedNodeId: null });
      return;
    }

    const node = get().nodes.find((n) => n.id === nodeId);
    if (!node) return;

    if (node.status === "locked") {
      get().showToast("Complete prerequisite nodes first to unlock this concept.");
      return;
    }

    set({ selectedNodeId: nodeId });
    void get().refreshNodeQuizAvailability(nodeId);
    void getNodeFlashcards(nodeId)
      .then((cards) => {
        const flashcardCounts = new Map(get().flashcardCounts);
        flashcardCounts.set(nodeId, cards.length);
        set({ flashcardCounts });
      })
      .catch((error) => {
        get().showToast(
          `Could not check lesson flashcards: ${
            error instanceof Error ? error.message : String(error)
          }`
        );
      });

    // Auto-hydrate lesson + Mermaid diagram + flashcards on first open
    if (
      node.is_hydrated === 0 &&
      !get().hydratingNodeIds.has(node.id)
    ) {
      const ws = get().workspaces.find((w) => w.id === node.workspace_id);
      const hydratingNodeIds = new Set(get().hydratingNodeIds);
      hydratingNodeIds.add(node.id);
      const hydrationErrors = new Map(get().hydrationErrors);
      hydrationErrors.delete(node.id);
      const lessonGenerationText = new Map(get().lessonGenerationText);
      lessonGenerationText.set(node.id, "");
      set({ hydratingNodeIds, hydrationErrors, lessonGenerationText });
      let lastProgressUpdate = 0;
      try {
        const hydrated = await serializeLessonGeneration(() =>
          hydrateNodeContent(
            node,
            ws?.title ?? "Noesis Course",
            (text) => {
              const now = Date.now();
              if (text && now - lastProgressUpdate < 100) return;
              lastProgressUpdate = now;
              const progress = new Map(get().lessonGenerationText);
              progress.set(node.id, text as unknown as string);
              set({ lessonGenerationText: progress });
            }
          )
        );
        const progress = new Map(get().lessonGenerationText);
        progress.set(node.id, hydrated.lessonMarkdown as unknown as string);
        set({ lessonGenerationText: progress });
        await hydrateNodeBatch(
          node.id,
          hydrated.lessonMarkdown,
          hydrated.mermaidDiagram,
          JSON.stringify(hydrated.citations),
          JSON.stringify(hydrated.quizBlueprint),
          []
        );
        const updatedNodes = get().nodes.map((n) =>
          n.id === node.id
            ? {
                ...n,
                is_hydrated: 1,
                lesson_markdown: hydrated.lessonMarkdown,
                mermaid_diagram: hydrated.mermaidDiagram,
                quiz_blueprint_json: JSON.stringify(hydrated.quizBlueprint),
                source_citations: JSON.stringify(hydrated.citations),
                status: n.status === "unlocked" ? ("in_progress" as const) : n.status,
              }
            : n
        );
        const dueCards = node.workspace_id
          ? await getDueFlashcards(node.workspace_id)
          : get().dueCards;
        set({ nodes: updatedNodes, dueCards });
      } catch (err) {
        const hydrationErrors = new Map(get().hydrationErrors);
        hydrationErrors.set(
          node.id,
          err instanceof Error ? err.message : "Failed to generate node lesson."
        );
        set({ hydrationErrors });
        get().showToast(
          err instanceof Error ? err.message : "Failed to generate node lesson."
        );
      } finally {
        const remainingHydrations = new Set(get().hydratingNodeIds);
        remainingHydrations.delete(node.id);
        const lessonGenerationText = new Map(get().lessonGenerationText);
        lessonGenerationText.delete(node.id);
        set({ hydratingNodeIds: remainingHydrations, lessonGenerationText });
      }
    }
  },

  retryLessonWork: (nodeId) => {
    void get().regenerateNodeLesson(nodeId);
  },
  startLessonGeneration: async (nodeId) => {
    await get().regenerateNodeLesson(nodeId);
  },
  generateNextLessonPage: async (nodeId) => {
    await get().regenerateNodeLesson(nodeId);
  },
  generateMoreLessonPage: async (nodeId) => {
    await get().regenerateNodeLesson(nodeId);
  },
  importLessonPdf: async (_nodeId, _filePath) => {
    get().showToast("Import PDF is not available in this build.");
  },

  regenerateLessonPage: async (_nodeId: string, _pageIndex: number) => {
    get().showToast('Regenerate page is not available in this build.');
  },

  regenerateNodeLesson: async (nodeId) => {
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    const workspace = get().workspaces.find(
      (item) => item.id === node.workspace_id
    );
    const hydratingNodeIds = new Set(get().hydratingNodeIds);
    hydratingNodeIds.add(nodeId);
    const hydrationErrors = new Map(get().hydrationErrors);
    hydrationErrors.delete(nodeId);
    const lessonGenerationText = new Map(get().lessonGenerationText);
    lessonGenerationText.set(nodeId, "");
    set({ hydratingNodeIds, hydrationErrors, lessonGenerationText });
    let lastProgressUpdate = 0;

    try {
      const generated = await serializeLessonGeneration(() =>
        generateLessonMaterial(
          node,
          workspace?.title ?? "Noesis Course",
          (text) => {
            const now = Date.now();
            if (text && now - lastProgressUpdate < 100) return;
            lastProgressUpdate = now;
            const progress = new Map(get().lessonGenerationText);
            progress.set(nodeId, text);
            set({ lessonGenerationText: progress });
          }
        )
      );
      const progress = new Map(get().lessonGenerationText);
      progress.set(nodeId, generated.lessonMarkdown);
      set({ lessonGenerationText: progress });
      await updateNodeLessonContent(
        nodeId,
        generated.lessonMarkdown,
        generated.mermaidDiagram || null,
        JSON.stringify(generated.citations),
        JSON.stringify(generated.quizBlueprint)
      );
      set((state) => ({
        nodes: state.nodes.map((item) =>
          item.id === nodeId
            ? {
                ...item,
                is_hydrated: 1,
                lesson_markdown: generated.lessonMarkdown,
                mermaid_diagram: generated.mermaidDiagram || null,
                quiz_blueprint_json: JSON.stringify(generated.quizBlueprint),
                source_citations: JSON.stringify(generated.citations),
              }
            : item
        ),
      }));
      get().showToast("Lesson regenerated.");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to regenerate lesson.";
      const nextErrors = new Map(get().hydrationErrors);
      nextErrors.set(nodeId, message);
      set({ hydrationErrors: nextErrors });
      get().showToast(message);
    } finally {
      const remainingHydrations = new Set(get().hydratingNodeIds);
      remainingHydrations.delete(nodeId);
      const lessonGenerationText = new Map(get().lessonGenerationText);
      lessonGenerationText.delete(nodeId);
      set({ hydratingNodeIds: remainingHydrations, lessonGenerationText });
    }
  },
});
