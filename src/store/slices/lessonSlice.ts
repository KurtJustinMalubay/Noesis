import {
  buildLessonContext,
  generateAdditionalLessonOutlinePage,
  generateLessonOutline,
  generateLessonPage,
  type LessonGenerationStageState,
} from "../../ai/curriculumService";
import { serializeLessonGeneration } from "../../ai/lessonGenerationQueue";
import { hapticTap } from "../../lib/haptics";
import { playBlockedCue, playReadyCue } from "../../lib/sound";
import { isBrowserDevPreview } from "../../db/client";
import {
  getDueFlashcards,
  getNodeFlashcards,
} from "../../db/repositories/flashcardRepo";
import {
  hydrateNodeBatch,
  updateNodeLessonContent,
} from "../../db/repositories/graphRepo";
import {
  listLessonPages,
  replaceLessonPages,
  saveLessonOutline,
  saveLessonPage,
} from "../../db/repositories/lessonPageRepo";
import type { GraphNode, LessonOutline, LessonPage } from "../../types/domain";
import {
  appendLessonOutlinePage,
  ensureLessonOutlineCoversPages,
  parseLessonOutline,
} from "../../utils/lessonPages";
import { splitMarkdownIntoHeadingSections } from "../../utils/markdownSections";
import type { GetState, LessonRetryTarget, NoesisState, SetState } from "../storeTypes";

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
  lessonGenerationText: Map<string, any>;
};

function mergeHeadingOnlySections(
  sections: Array<{ label: string; markdown: string }>
): Array<{ label: string; markdown: string }> {
  const merged: Array<{ label: string; markdown: string }> = [];
  let pendingPrefix = "";
  let pendingLabel = "";

  for (const section of sections) {
    const lines = section.markdown
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const isHeadingOnly = lines.length <= 1 && /^#{1,4}\s+/.test(lines[0] ?? "");
    if (isHeadingOnly && sections.length > 1) {
      pendingPrefix = pendingPrefix
        ? `${pendingPrefix}\n\n${section.markdown.trim()}`
        : section.markdown.trim();
      if (!pendingLabel) pendingLabel = section.label;
      continue;
    }
    const markdown = pendingPrefix
      ? `${pendingPrefix}\n\n${section.markdown.trim()}`
      : section.markdown.trim();
    merged.push({
      label: section.label || pendingLabel || `Page ${merged.length + 1}`,
      markdown,
    });
    pendingPrefix = "";
    pendingLabel = "";
  }

  if (pendingPrefix) {
    if (merged.length > 0) {
      merged[merged.length - 1] = {
        ...merged[merged.length - 1],
        markdown: `${merged[merged.length - 1].markdown}\n\n${pendingPrefix}`,
      };
    } else {
      merged.push({ label: pendingLabel || "Overview", markdown: pendingPrefix });
    }
  }

  return merged;
}

function buildLegacyPagesFromNode(node: GraphNode): {
  pages: LessonPage[];
  outline: LessonOutline;
} {
  const rawMarkdown = (node.lesson_markdown ?? "").trim();
  const rawSections = mergeHeadingOnlySections(
    splitMarkdownIntoHeadingSections(rawMarkdown)
  );
  const effectiveSections =
    rawSections.length > 0
      ? rawSections
      : [{ label: node.title.trim() || "Overview", markdown: rawMarkdown }];

  const now = Date.now();
  const pages: LessonPage[] = effectiveSections.map((section, index) => ({
    node_id: node.id,
    page_index: index,
    title: (section.label || `Page ${index + 1}`).trim().slice(0, 120),
    markdown: section.markdown,
    mermaid_diagram: index === 0 ? node.mermaid_diagram ?? null : null,
    created_at: now + index,
  }));

  const outline: LessonOutline = {
    summary: node.summary_hint?.trim() || "",
    pages: pages.map((page) => ({
      title: page.title,
      summary: "",
    })),
  };

  return { pages, outline };
}

function getWorkspaceTitle(get: GetState, workspaceId: string | null): string {
  if (!workspaceId) return "Noesis Course";
  return (
    get().workspaces.find((item) => item.id === workspaceId)?.title ??
    "Noesis Course"
  );
}

function setNodeHydrating(
  set: SetState,
  get: GetState,
  nodeId: string,
  retryTarget?: LessonRetryTarget
) {
  const hydratingNodeIds = new Set(get().hydratingNodeIds);
  hydratingNodeIds.add(nodeId);
  const hydrationErrors = new Map(get().hydrationErrors);
  hydrationErrors.delete(nodeId);
  const lessonGenerationStage = new Map(get().lessonGenerationStage);
  lessonGenerationStage.set(nodeId, { stage: "drafting" });
  const lessonGenerationText = new Map(get().lessonGenerationText);
  lessonGenerationText.set(nodeId, "");
  const lessonRetryTargets = new Map(get().lessonRetryTargets);
  if (retryTarget) {
    lessonRetryTargets.set(nodeId, retryTarget);
  }
  set({
    hydratingNodeIds,
    hydrationErrors,
    lessonGenerationStage,
    lessonGenerationText,
    lessonRetryTargets,
  });
}

function setNodeStage(
  set: SetState,
  get: GetState,
  nodeId: string,
  stage: LessonGenerationStageState
) {
  const lessonGenerationStage = new Map(get().lessonGenerationStage);
  lessonGenerationStage.set(nodeId, stage);
  set({ lessonGenerationStage });
}

function setNodeRetryTarget(
  set: SetState,
  get: GetState,
  nodeId: string,
  retryTarget: LessonRetryTarget
) {
  const lessonRetryTargets = new Map(get().lessonRetryTargets);
  lessonRetryTargets.set(nodeId, retryTarget);
  set({ lessonRetryTargets });
}

function clearNodeHydrating(set: SetState, get: GetState, nodeId: string) {
  const remainingHydrations = new Set(get().hydratingNodeIds);
  remainingHydrations.delete(nodeId);
  const lessonGenerationStage = new Map(get().lessonGenerationStage);
  lessonGenerationStage.delete(nodeId);
  const lessonGenerationText = new Map(get().lessonGenerationText);
  lessonGenerationText.delete(nodeId);
  set({
    hydratingNodeIds: remainingHydrations,
    lessonGenerationStage,
    lessonGenerationText,
  });
}

function setNodeError(
  set: SetState,
  get: GetState,
  nodeId: string,
  message: string
) {
  const hydrationErrors = new Map(get().hydrationErrors);
  hydrationErrors.set(nodeId, message);
  set({ hydrationErrors });
  get().showToast(message);
}

function setNodeLessonPages(
  set: SetState,
  get: GetState,
  nodeId: string,
  pages: LessonPage[]
) {
  const sorted = [...pages].sort((a, b) => a.page_index - b.page_index);
  const lessonPages = new Map(get().lessonPages);
  lessonPages.set(nodeId, sorted);
  set({ lessonPages });
}

async function ensureLessonPagesLoaded(
  set: SetState,
  get: GetState,
  nodeId: string
): Promise<LessonPage[]> {
  if (isBrowserDevPreview()) {
    return get().lessonPages.get(nodeId) ?? [];
  }

  const loaded = await listLessonPages(nodeId);
  if (loaded.length > 0) {
    setNodeLessonPages(set, get, nodeId, loaded);
    return loaded;
  }

  const node = get().nodes.find((item) => item.id === nodeId);
  if (node && node.is_hydrated === 1 && node.lesson_markdown?.trim()) {
    const { pages, outline } = buildLegacyPagesFromNode(node);
    const existingOutline = parseLessonOutline(node.lesson_outline_json);
    const effectiveOutline = existingOutline
      ? ensureLessonOutlineCoversPages(existingOutline, pages)
      : outline;
    const agg = await replaceLessonPages(nodeId, pages);
    await saveLessonOutline(nodeId, effectiveOutline);
    const outlineJson = JSON.stringify(effectiveOutline);
    set((state) => ({
      nodes: state.nodes.map((item) =>
        item.id === nodeId
          ? {
              ...item,
              lesson_markdown: agg.lessonMarkdown,
              mermaid_diagram: agg.mermaidDiagram,
              lesson_outline_json: outlineJson,
            }
          : item
      ),
    }));
    setNodeLessonPages(set, get, nodeId, pages);
    return pages;
  }

  return [];
}

function mergeCitationLists(
  existingJson: string | null | undefined,
  incoming: string[]
): string[] {
  let existing: string[] = [];
  if (existingJson) {
    try {
      const parsed = JSON.parse(existingJson) as unknown;
      if (Array.isArray(parsed)) {
        existing = parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      existing = [];
    }
  }
  return Array.from(new Set([...existing, ...incoming]));
}

async function generateFirstLessonPage(
  set: SetState,
  get: GetState,
  node: GraphNode,
  mode: "start" | "regenerateLesson"
) {
  const workspaceTitle = getWorkspaceTitle(get, node.workspace_id);
  const onStage = (stage: LessonGenerationStageState) =>
    setNodeStage(set, get, node.id, stage);
  const context = await buildLessonContext(node, onStage);

  const outline = await generateLessonOutline(
    node,
    workspaceTitle,
    context,
    onStage
  );
  await saveLessonOutline(node.id, outline);
  const outlineJson = JSON.stringify(outline);
  set((state) => ({
    nodes: state.nodes.map((item) =>
      item.id === node.id ? { ...item, lesson_outline_json: outlineJson } : item
    ),
  }));

  const generated = await generateLessonPage(
    node,
    workspaceTitle,
    outline,
    0,
    [],
    context,
    onStage
  );

  const firstPage: LessonPage = {
    node_id: node.id,
    page_index: 0,
    title: generated.title,
    markdown: generated.markdown,
    mermaid_diagram: generated.mermaidDiagram,
    created_at: Date.now(),
  };

  const agg = await replaceLessonPages(node.id, [firstPage]);
  const citationsJson = JSON.stringify(
    Array.from(new Set([...context.citations, ...generated.citations]))
  );
  if (mode === "start") {
    await hydrateNodeBatch(
      node.id,
      agg.lessonMarkdown ?? generated.markdown,
      agg.mermaidDiagram,
      citationsJson,
      node.quiz_blueprint_json ?? null,
      []
    );
  } else {
    await updateNodeLessonContent(
      node.id,
      agg.lessonMarkdown ?? generated.markdown,
      agg.mermaidDiagram,
      citationsJson,
      node.quiz_blueprint_json ?? null
    );
  }

  const dueCards =
    mode === "start" && node.workspace_id
      ? await getDueFlashcards(node.workspace_id)
      : get().dueCards;

  set((state) => ({
    nodes: state.nodes.map((item) =>
      item.id === node.id
        ? {
            ...item,
            is_hydrated: 1,
            lesson_markdown: agg.lessonMarkdown ?? generated.markdown,
            mermaid_diagram: agg.mermaidDiagram,
            lesson_outline_json: outlineJson,
            source_citations: citationsJson,
            status:
              mode === "start" && item.status === "unlocked"
                ? ("in_progress" as const)
                : item.status,
          }
        : item
    ),
    dueCards,
  }));
  setNodeLessonPages(set, get, node.id, [firstPage]);
}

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
      playBlockedCue();
      hapticTap();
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

    if (isBrowserDevPreview()) {
      return;
    }

    try {
      await ensureLessonPagesLoaded(set, get, nodeId);
    } catch (error) {
      get().showToast(
        `Could not load lesson pages: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }

    const latestNode = get().nodes.find((n) => n.id === nodeId);
    if (
      latestNode &&
      latestNode.is_hydrated === 0 &&
      !get().hydratingNodeIds.has(nodeId)
    ) {
      await get().startLessonGeneration(nodeId);
    }
  },

  retryLessonWork: (nodeId: string) => {
    const target = get().lessonRetryTargets.get(nodeId);
    if (!target || target.type === "start") {
      void get().startLessonGeneration(nodeId);
      return;
    }
    if (target.type === "generateNext") {
      void get().generateNextLessonPage(nodeId);
      return;
    }
    if (target.type === "generateMore") {
      void get().generateMoreLessonPage(nodeId);
      return;
    }
    if (target.type === "regeneratePage") {
      void get().regenerateLessonPage(nodeId, target.pageIndex);
      return;
    }
    void get().regenerateNodeLesson(nodeId);
  },

  startLessonGeneration: async (nodeId: string) => {
    if (isBrowserDevPreview()) return;
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    setNodeHydrating(set, get, nodeId, { type: "start" });
    const startedAt = Date.now();
    try {
      await serializeLessonGeneration(() =>
        generateFirstLessonPage(set, get, node, "start")
      );
      if (Date.now() - startedAt >= 3000) playReadyCue();
    } catch (err) {
      setNodeError(
        set,
        get,
        nodeId,
        err instanceof Error ? err.message : "Failed to generate node lesson."
      );
    } finally {
      clearNodeHydrating(set, get, nodeId);
    }
  },

  generateNextLessonPage: async (nodeId: string) => {
    if (isBrowserDevPreview()) return;
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    const existingPages = await ensureLessonPagesLoaded(set, get, nodeId);
    const parsedOutline = parseLessonOutline(node.lesson_outline_json);
    if (!parsedOutline) {
      await get().generateMoreLessonPage(nodeId);
      return;
    }

    const nextIndex = existingPages.length;
    if (nextIndex >= parsedOutline.pages.length) {
      await get().generateMoreLessonPage(nodeId);
      return;
    }

    setNodeHydrating(set, get, nodeId, { type: "generateNext" });
    const startedAt = Date.now();
    try {
      await serializeLessonGeneration(async () => {
        const workspaceTitle = getWorkspaceTitle(get, node.workspace_id);
        const onStage = (stage: LessonGenerationStageState) =>
          setNodeStage(set, get, nodeId, stage);
        const context = await buildLessonContext(node, onStage);
        const generated = await generateLessonPage(
          node,
          workspaceTitle,
          parsedOutline,
          nextIndex,
          existingPages,
          context,
          onStage
        );
        const newPage: LessonPage = {
          node_id: nodeId,
          page_index: nextIndex,
          title: generated.title,
          markdown: generated.markdown,
          mermaid_diagram: generated.mermaidDiagram,
          created_at: Date.now(),
        };
        const agg = await saveLessonPage(newPage);
        const mergedCitations = JSON.stringify(
          mergeCitationLists(node.source_citations, generated.citations)
        );
        await updateNodeLessonContent(
          nodeId,
          agg.lessonMarkdown ?? generated.markdown,
          agg.mermaidDiagram,
          mergedCitations,
          node.quiz_blueprint_json ?? null
        );
        setNodeLessonPages(set, get, nodeId, [...existingPages, newPage]);
          set((state) => ({
          nodes: state.nodes.map((item) =>
            item.id === nodeId
              ? {
                  ...item,
                  is_hydrated: 1,
                  lesson_markdown: agg.lessonMarkdown,
                  mermaid_diagram: agg.mermaidDiagram,
                  source_citations: mergedCitations,
                }
              : item
          ),
        }));
      });
      if (Date.now() - startedAt >= 3000) playReadyCue();
    } catch (err) {
      setNodeError(
        set,
        get,
        nodeId,
        err instanceof Error ? err.message : "Failed to generate next lesson page."
      );
    } finally {
      clearNodeHydrating(set, get, nodeId);
    }
  },

  generateMoreLessonPage: async (nodeId: string) => {
    if (isBrowserDevPreview()) return;
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    setNodeHydrating(set, get, nodeId, { type: "generateMore" });
    const startedAt = Date.now();
    try {
      await serializeLessonGeneration(async () => {
        const existingPages = await ensureLessonPagesLoaded(set, get, nodeId);
        const workspaceTitle = getWorkspaceTitle(get, node.workspace_id);
        const onStage = (stage: LessonGenerationStageState) =>
          setNodeStage(set, get, nodeId, stage);
        const context = await buildLessonContext(node, onStage);
        const baseOutline: LessonOutline = parseLessonOutline(
          node.lesson_outline_json
        ) ?? {
          summary: node.summary_hint?.trim() || "",
          pages: existingPages.map((page) => ({
            title: page.title,
            summary: "",
          })),
        };
        const coveredOutline = ensureLessonOutlineCoversPages(
          baseOutline,
          existingPages
        );
        const nextOutlinePage = await generateAdditionalLessonOutlinePage(
          node,
          workspaceTitle,
          coveredOutline,
          existingPages,
          context
        );
        const updatedOutline = appendLessonOutlinePage(
          coveredOutline,
          nextOutlinePage
        );
        await saveLessonOutline(nodeId, updatedOutline);
        const outlineJson = JSON.stringify(updatedOutline);
        set((state) => ({
          nodes: state.nodes.map((item) =>
            item.id === nodeId
              ? { ...item, lesson_outline_json: outlineJson }
              : item
          ),
        }));

        // Switch retry target so a page failure retries generating this planned page
        // instead of appending another duplicate outline entry.
        setNodeRetryTarget(set, get, nodeId, { type: "generateNext" });

        const nextIndex = existingPages.length;
        const generated = await generateLessonPage(
          node,
          workspaceTitle,
          updatedOutline,
          nextIndex,
          existingPages,
          context,
          (stage) => setNodeStage(set, get, nodeId, stage)
        );
        const newPage: LessonPage = {
          node_id: nodeId,
          page_index: nextIndex,
          title: generated.title,
          markdown: generated.markdown,
          mermaid_diagram: generated.mermaidDiagram,
          created_at: Date.now(),
        };
        const agg = await saveLessonPage(newPage);
        const mergedCitations = JSON.stringify(
          mergeCitationLists(node.source_citations, generated.citations)
        );
        await updateNodeLessonContent(
          nodeId,
          agg.lessonMarkdown ?? generated.markdown,
          agg.mermaidDiagram,
          mergedCitations,
          node.quiz_blueprint_json ?? null
        );
        setNodeLessonPages(set, get, nodeId, [...existingPages, newPage]);
        set((state) => ({
          nodes: state.nodes.map((item) =>
            item.id === nodeId
              ? {
                  ...item,
                  is_hydrated: 1,
                  lesson_markdown: agg.lessonMarkdown,
                  mermaid_diagram: agg.mermaidDiagram,
                  lesson_outline_json: outlineJson,
                  source_citations: mergedCitations,
                }
              : item
          ),
        }));
      });
      if (Date.now() - startedAt >= 3000) playReadyCue();
    } catch (err) {
      setNodeError(
        set,
        get,
        nodeId,
        err instanceof Error
          ? err.message
          : "Failed to continue this lesson with a new page."
      );
    } finally {
      clearNodeHydrating(set, get, nodeId);
    }
  },

  importLessonPdf: async (_nodeId, _filePath) => {
    get().showToast("Import PDF is not available in this build.");
  },

  regenerateLessonPage: async (nodeId: string, pageIndex: number) => {
    if (isBrowserDevPreview()) return;
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    setNodeHydrating(set, get, nodeId, { type: "regeneratePage", pageIndex });
    const startedAt = Date.now();
    try {
      await serializeLessonGeneration(async () => {
        const existingPages = await ensureLessonPagesLoaded(set, get, nodeId);
        const workspaceTitle = getWorkspaceTitle(get, node.workspace_id);
        const onStage = (stage: LessonGenerationStageState) =>
          setNodeStage(set, get, nodeId, stage);
        const context = await buildLessonContext(node, onStage);
        const baseOutline: LessonOutline = parseLessonOutline(
          node.lesson_outline_json
        ) ?? {
          summary: node.summary_hint?.trim() || "",
          pages: existingPages.map((page) => ({
            title: page.title,
            summary: "",
          })),
        };
        const outline = ensureLessonOutlineCoversPages(
          baseOutline,
          existingPages
        );
        if (!outline.pages[pageIndex]) {
          throw new Error(`Page ${pageIndex + 1} is not in this lesson outline.`);
        }
        const previousPages = existingPages.filter(
          (page) => page.page_index < pageIndex
        );
        const generated = await generateLessonPage(
          node,
          workspaceTitle,
          outline,
          pageIndex,
          previousPages,
          context,
          (stage) => setNodeStage(set, get, nodeId, stage)
        );
        const updatedPage: LessonPage = {
          node_id: nodeId,
          page_index: pageIndex,
          title: generated.title,
          markdown: generated.markdown,
          mermaid_diagram: generated.mermaidDiagram,
          created_at: Date.now(),
        };
        const agg = await saveLessonPage(updatedPage);
        const mergedCitations = JSON.stringify(
          mergeCitationLists(node.source_citations, generated.citations)
        );
        await updateNodeLessonContent(
          nodeId,
          agg.lessonMarkdown ?? generated.markdown,
          agg.mermaidDiagram,
          mergedCitations,
          node.quiz_blueprint_json ?? null
        );
        const nextPages = existingPages.some(
          (page) => page.page_index === pageIndex
        )
          ? existingPages.map((page) =>
              page.page_index === pageIndex ? updatedPage : page
            )
          : [...existingPages, updatedPage];
        setNodeLessonPages(set, get, nodeId, nextPages);
        set((state) => ({
          nodes: state.nodes.map((item) =>
            item.id === nodeId
              ? {
                  ...item,
                  is_hydrated: 1,
                  lesson_markdown: agg.lessonMarkdown,
                  mermaid_diagram: agg.mermaidDiagram,
                  source_citations: mergedCitations,
                }
              : item
          ),
        }));
      });
      if (Date.now() - startedAt >= 3000) playReadyCue();
      get().showToast(`Page ${pageIndex + 1} regenerated.`);
    } catch (error) {
      setNodeError(
        set,
        get,
        nodeId,
        error instanceof Error
          ? error.message
          : `Failed to regenerate page ${pageIndex + 1}.`
      );
    } finally {
      clearNodeHydrating(set, get, nodeId);
    }
  },

  regenerateNodeLesson: async (nodeId) => {
    if (isBrowserDevPreview()) return;
    if (get().hydratingNodeIds.has(nodeId)) return;
    const node = get().nodes.find((item) => item.id === nodeId);
    if (!node) return;

    setNodeHydrating(set, get, nodeId, { type: "regenerateLesson" });
    const startedAt = Date.now();
    try {
      await serializeLessonGeneration(() =>
        generateFirstLessonPage(set, get, node, "regenerateLesson")
      );
      if (Date.now() - startedAt >= 3000) playReadyCue();
      get().showToast("Lesson regenerated.");
    } catch (error) {
      setNodeError(
        set,
        get,
        nodeId,
        error instanceof Error ? error.message : "Failed to regenerate lesson."
      );
    } finally {
      clearNodeHydrating(set, get, nodeId);
    }
  },
});
