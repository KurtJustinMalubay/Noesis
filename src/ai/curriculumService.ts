import {
  generateGeminiJson,
  generateGeminiText,
  getLocalOutputTokenBudget,
  isLocalAiSettings,
  isRateLimitApiError,
  parseOrRepairGeminiJson,
  streamGeminiText,
  type GeminiGroundingChunk,
  type GeminiRequestOptions,
} from "./geminiClient";
import { extractLessonMermaid } from "./lessonResponse.ts";
import {
  formatLearnerLevelContext,
  LESSON_DESIGN_GUIDANCE,
} from "./learnerProfile.ts";
import { loadAiSettings } from "./keyStore";
import { getMonthlyGroundingQueries } from "./usage";
import {
  evaluateVaultCoverage,
  extractDomainFromUrl,
  getSourceTokenBudget,
  packMergedSources,
  resolveGroundingStrategy,
  type GroundingStrategy,
  type SourceOrigin,
  type SourcePassage,
  type VaultCoverageTier,
} from "./sourceMerger";
import {
  getCachedWebSources,
  saveCachedWebSources,
} from "../db/repositories/webCacheRepo";
import {
  webSearchByok,
  webSearchOpenSources,
  type WebSourceResult,
} from "../services/tauri/webResearchIpc";
import {
  buildTutorPayload,
  extractRelevantLessonContext,
  minifyContextText,
  type TutorPayload,
} from "./tokenOptimizer";
import {
  extractLessonImageRequest,
  isLessonImageTitleRelevant,
  replaceLessonImageRequest,
} from "./lessonImageMarkers";
import { deduplicateCurriculumEdges } from "../utils/curriculumDag";
import {
  getLessonOutlinePageRange,
  type LessonDepth,
} from "../utils/lessonPages.ts";
import { validateMermaidDiagram } from "../utils/mermaid";
import { normalizeMathMarkdown } from "../shared/ui/normalizeMathMarkdown";
import { searchVaultFts } from "../db/repositories/documentRepo";
import {
  deleteGeneratedWorkspace,
  saveGeneratedWorkspace,
} from "../db/repositories/curriculumRepo";
import {
  buildInitialGraphNodes,
  validateAndLayerDag,
  type SkeletonEdgeInput,
  type SkeletonNodeInput,
} from "../engine/dagTopology";
import { computeSugiyamaLayout } from "../engine/sugiyamaLayout";
import type {
  CurriculumTreeNode,
  Flashcard,
  GraphEdge,
  GraphNode,
  LessonOutline,
  LessonOutlinePage,
  LessonPage,
  Workspace,
} from "../types/domain";
import {
  loadTutorMessagesForSummary,
  updateTutorRollingSummary,
  type TutorLessonContext,
  type TutorMessageSummaryCursor,
  type TutorThread,
} from "../db/repositories/tutorRepo";

interface RawCurriculumResponse {
  workspace_title: string;
  root_domain: string;
  nodes: SkeletonNodeInput[];
  edges: SkeletonEdgeInput[];
}

const tutorSummaryInFlight = new Set<string>();

export const CURRICULUM_SAVING_PHASE = "Saving…";

export interface CurriculumProgress {
  phase: string;
  nodeTitles: string[];
}

export type LessonGenerationStage =
  | "gathering_context"
  | "searching_web"
  | "merging_sources"
  | "reading_pdf"
  | "drafting"
  | "structuring"
  | "checking_diagram"
  | "adding_images"
  | "writing_page";

export interface LessonGenerationStageState {
  stage: LessonGenerationStage;
  page?: { index: number; total: number };
  detail?: string;
}

export const LESSON_STAGE_LABELS: Record<LessonGenerationStage, string> = {
  gathering_context: "Gathering context…",
  searching_web: "Searching sources…",
  merging_sources: "Merging sources…",
  reading_pdf: "Reading PDF…",
  drafting: "Drafting lesson…",
  structuring: "Structuring notes…",
  checking_diagram: "Checking the diagram…",
  adding_images: "Adding images…",
  writing_page: "Writing page…",
};

export function describeLessonStage(state: LessonGenerationStageState): {
  label: string;
  detail?: string;
} {
  if (state.page) {
    const stageLabel = LESSON_STAGE_LABELS[state.stage].replace(/…$/, "");
    return {
      label: `Writing page ${state.page.index}…`,
      detail: `Page ${state.page.index} of ${state.page.total} · ${stageLabel}`,
    };
  }
  return {
    label: LESSON_STAGE_LABELS[state.stage],
    ...(state.detail ? { detail: state.detail } : {}),
  };
}


export interface CurriculumSourceDocument {
  name: string;
  text: string;
}

export interface CurriculumTreeDraft {
  title: string;
  nodes: Array<
    Pick<
      CurriculumTreeNode,
      "id" | "title" | "summary_hint" | "group_title" | "layer_index"
    >
  >;
  edges: Array<{ source_id: string; target_id: string }>;
}

interface GeneratedCurriculumTreeResponse {
  title: string;
  subjects: Array<{
    id: string;
    title: string;
    summary: string;
    group: string;
  }>;
  prerequisites: Array<[string, string]>;
}

export async function generateCurriculumTreeDraft(
  topicPrompt: string,
  sourceDocument?: CurriculumSourceDocument,
  onProgress?: (phase: string) => void
): Promise<CurriculumTreeDraft> {
  const prompt = topicPrompt.trim();
  if (!prompt && !sourceDocument) {
    throw new Error("Describe the curriculum or add a syllabus document.");
  }
  onProgress?.("Mapping out concepts…");
  const vaultHits = sourceDocument ? [] : await searchVaultFts(prompt, 8);
  const sourceText = sourceDocument
    ? minifyContextText(sourceDocument.text).slice(0, 12_000)
    : vaultHits
        .map((hit, index) =>
          `[Source ${index + 1}: ${hit.file_name}${hit.heading ? ` > ${hit.heading}` : ""}]\n${hit.content.slice(0, 1_000)}`
        )
        .join("\n\n---\n\n");
  const response = await generateGeminiJson<GeneratedCurriculumTreeResponse>({
    tier: "synthesis",
    temperature: 0.1,
    maxOutputTokens: 4096,
    systemInstruction:
      "Build curriculum map of 4-20 distinct courses (not lesson concepts). Title=program/term. Assign each subject a short semantic group (e.g. Core Foundations, Systems, Semester 1). Add prerequisite edges [prereqId,dependentId] only if supported; 0 edges ok. No cycles. JSON only.",
    userPrompt: `Request: ${prompt || sourceDocument?.name}\n${formatLearnerLevelContext()}${sourceDocument ? `\nSyllabus: ${sourceDocument.name}` : ""}\nSources:\n${sourceText || "None; follow request scope, do not guess prerequisites."}`,
    jsonSchema: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING" },
        subjects: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              title: { type: "STRING" },
              summary: { type: "STRING" },
              group: { type: "STRING" },
            },
            required: ["id", "title", "summary", "group"],
          },
        },
        prerequisites: {
          type: "ARRAY",
          items: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
      },
      required: ["title", "subjects", "prerequisites"],
    },
  }, validateGeneratedCurriculumTreeResponse);
  const idMap = new Map<string, string>();
  const nodes = response.subjects.map((subject) => {
    const id = crypto.randomUUID();
    idMap.set(subject.id, id);
    return {
      id,
      title: subject.title,
      summary_hint: subject.summary,
      group_title: subject.group,
      layer_index: 0,
    };
  });
  const resolveNodeId = (id: string) => {
    const mappedId = idMap.get(id);
    if (!mappedId) throw new Error("Curriculum prerequisite references an unknown subject.");
    return mappedId;
  };
  const edges = deduplicateCurriculumEdges(
    response.prerequisites.map(([sourceId, targetId]) => ({
      source_id: resolveNodeId(sourceId),
      target_id: resolveNodeId(targetId),
    }))
  );
  const validation = validateAndLayerDag(
    "curriculum-tree",
    nodes.map(({ id, title, summary_hint }) => ({
      id,
      title,
      summary_hint,
    })),
    edges
  );
  if (
    validation.removedCycleEdges.length > 0 ||
    validation.validEdges.length !== edges.length
  ) {
    throw new Error("The generated prerequisites form a cycle. Please try again.");
  }
  return {
    title: response.title,
    nodes: nodes.map((node) => ({
      ...node,
      layer_index: validation.layerByNode.get(node.id) ?? 0,
    })),
    edges,
  };
}

function validateGeneratedCurriculumTreeResponse(
  value: unknown
): GeneratedCurriculumTreeResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The generated curriculum map must be an object.");
  }
  const response = value as Record<string, unknown>;
  const title = typeof response.title === "string" ? response.title.trim() : "";
  if (!title || title.length > 120) {
    throw new Error("The generated curriculum map needs a concise title.");
  }
  if (
    !Array.isArray(response.subjects) ||
    response.subjects.length < 4 ||
    response.subjects.length > 20
  ) {
    throw new Error("The generated curriculum map must contain 4 to 20 subjects.");
  }
  const ids = new Set<string>();
  const titles = new Set<string>();
  const subjects = response.subjects.map((subject, index) => {
    if (!subject || typeof subject !== "object" || Array.isArray(subject)) {
      throw new Error(`Curriculum subject ${index + 1} must be an object.`);
    }
    const record = subject as Record<string, unknown>;
    const id = typeof record.id === "string" ? record.id.trim() : "";
    const subjectTitle =
      typeof record.title === "string" ? record.title.trim() : "";
    const summary =
      typeof record.summary === "string" ? record.summary.trim() : "";
    const group =
      typeof record.group === "string" ? record.group.trim() : "";
    if (
      !id ||
      id.length > 80 ||
      !subjectTitle ||
      subjectTitle.length > 120 ||
      !summary ||
      summary.length > 500 ||
      !group ||
      group.length > 80
    ) {
      throw new Error(`Curriculum subject ${index + 1} is incomplete or too long.`);
    }
    const normalizedTitle = subjectTitle.toLowerCase();
    if (ids.has(id) || titles.has(normalizedTitle)) {
      throw new Error(`Curriculum subjects must be unique: ${subjectTitle}.`);
    }
    ids.add(id);
    titles.add(normalizedTitle);
    return { id, title: subjectTitle, summary, group };
  });
  if (!Array.isArray(response.prerequisites)) {
    throw new Error("The generated curriculum map is missing prerequisites.");
  }
  const prerequisites = response.prerequisites.map((edge, index) => {
    if (
      !Array.isArray(edge) ||
      edge.length !== 2 ||
      typeof edge[0] !== "string" ||
      typeof edge[1] !== "string" ||
      !ids.has(edge[0]) ||
      !ids.has(edge[1]) ||
      edge[0] === edge[1]
    ) {
      throw new Error(`Curriculum prerequisite ${index + 1} is invalid.`);
    }
    return [edge[0], edge[1]] as [string, string];
  });
  const validation = validateAndLayerDag(
    "validation",
    subjects.map(({ id, title, summary }) => ({
      id,
      title,
      summary_hint: summary,
    })),
    prerequisites.map(([source_id, target_id]) => ({ source_id, target_id }))
  );
  if (validation.removedCycleEdges.length > 0) {
    throw new Error("The generated curriculum prerequisites contain a cycle.");
  }
  return { title, subjects, prerequisites };
}

interface CommonsImage {
  title: string;
  imageUrl: string;
  sourceUrl: string;
  attribution: string;
}

interface CommonsSearchResult {
  image: CommonsImage | null;
  warning: string | null;
}

async function searchCommonsImage(
  query: string,
  signal?: AbortSignal
): Promise<CommonsImage | null> {
  const searchUrl = new URL("https://commons.wikimedia.org/w/api.php");
  searchUrl.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrnamespace: "6",
    gsrlimit: "5",
    prop: "imageinfo",
    iiprop: "url|extmetadata",
    iiurlwidth: "1200",
    format: "json",
    origin: "*",
  }).toString();
  const controller = new AbortController();
  const abortSearch = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", abortSearch, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetch(searchUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      throw new Error(`Wikimedia Commons returned HTTP ${response.status}.`);
    }
    const payload: unknown = await response.json();
    if (!payload || typeof payload !== "object") return null;
    const queryData = (payload as Record<string, unknown>).query;
    if (!queryData || typeof queryData !== "object") return null;
    const pages = (queryData as Record<string, unknown>).pages;
    if (!pages || typeof pages !== "object") return null;
    for (const candidate of Object.values(pages as Record<string, unknown>)) {
      if (!candidate || typeof candidate !== "object") continue;
      const page = candidate as Record<string, unknown>;
      if (typeof page.title !== "string") continue;
      const title = page.title.replace(/^File:/i, "");
      if (!isLessonImageTitleRelevant(query, title)) continue;

      const imageInfo = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
      if (!imageInfo || typeof imageInfo !== "object") continue;
      const info = imageInfo as Record<string, unknown>;
      if (
        typeof info.thumburl !== "string" ||
        typeof info.descriptionurl !== "string"
      ) {
        continue;
      }
      const imageUrl = new URL(info.thumburl);
      const sourceUrl = new URL(info.descriptionurl);
      if (imageUrl.protocol !== "https:" || sourceUrl.protocol !== "https:") {
        continue;
      }
      const metadata =
        info.extmetadata && typeof info.extmetadata === "object"
          ? (info.extmetadata as Record<
              string,
              { value?: unknown; shortName?: unknown }
            >)
          : {};
      const creator =
        typeof metadata.Artist?.value === "string"
          ? metadata.Artist.value.replace(/<[^>]*>/g, "").trim()
          : "";
      const license =
        typeof metadata.LicenseShortName?.value === "string"
          ? metadata.LicenseShortName.value.trim()
          : "";
      return {
        title,
        imageUrl: imageUrl.toString(),
        sourceUrl: sourceUrl.toString(),
        attribution: `${title}${creator ? ` — ${creator}` : ""}${
          license ? ` (${license})` : ""
        }`,
      };
    }
    return null;
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abortSearch);
  }
}

async function searchCommonsImageSafely(
  query: string,
  signal?: AbortSignal
): Promise<CommonsSearchResult> {
  try {
    return { image: await searchCommonsImage(query, signal), warning: null };
  } catch {
    return {
      image: null,
      warning: "Online image search was unavailable; generated content has no image.",
    };
  }
}

function formatLessonImage(
  image: CommonsImage,
  includeAttribution = false
): string {
  const alt = image.title.replace(/[\[\]\r\n]/g, " ").trim();
  const url = image.imageUrl.replace(/[()]/g, (character) =>
    character === "(" ? "%28" : "%29"
  );
  const attribution = image.attribution.replace(
    /([\\`*_{}\[\]()#+.!|>~-])/g,
    "\\$1"
  );
  const sourceUrl = image.sourceUrl.replace(/\)/g, "%29");
  const imageMarkdown = `![${alt}](${url})${
    includeAttribution
      ? `\n\n*Image: [${attribution}](<${sourceUrl}>) · Wikimedia Commons*`
      : ""
  }`;
  return imageMarkdown;
}

export type WorkedExampleTool =
  | "mermaid"
  | "math"
  | "code"
  | "trace-table"
  | "analogy"
  | "image";

export async function generateWorkedExample(
  node: GraphNode,
  userPrompt: string,
  tools: WorkedExampleTool[],
  options: {
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
  } = {}
): Promise<string> {
  const vaultHits = await searchVaultFts(
    `${node.title} ${node.summary_hint} ${userPrompt}`,
    5,
    node.workspace_id
  );
  const vaultContext = vaultHits.length
    ? minifyContextText(
        vaultHits.map((hit) => `[${hit.file_name}] ${hit.content}`).join("\n\n")
      )
    : "";
  const lessonContext = node.lesson_markdown
    ? extractRelevantLessonContext(
        node.lesson_markdown,
        `${node.title} ${userPrompt}`,
        900,
        { lessonTitle: node.title }
      )
    : "";
  const toolInstructions: Record<WorkedExampleTool, string> = {
    mermaid:
      "Include valid Mermaid block (stateDiagram-v2, flowchart TD, sequenceDiagram, or graph).",
    math: String.raw`Step-by-step KaTeX math using \frac{a}{b}; never \over.`,
    code: "Include commented code + sample I/O trace.",
    "trace-table": "Include Markdown execution/state trace table.",
    analogy: "Include brief real-world analogy + where it breaks.",
    image:
      "If visual materially helps, put [[NOESIS_IMAGE: exact factual subject]] on own line; else omit.",
  };
  const selectedInstructions = tools.length
    ? tools.map((tool) => toolInstructions[tool]).join("\n")
    : "Pick best worked-example format for this concept.";
  const promptParts = [
    `Concept: ${node.title}\nScope: ${node.summary_hint}`,
    `Focus: ${userPrompt || "Representative example"}`,
    `Tools:\n${selectedInstructions}`,
    lessonContext ? `Lesson excerpt:\n${lessonContext}` : "",
    vaultContext ? `Local notes:\n${vaultContext}` : "",
  ].filter(Boolean);
  const generatedExample = await streamGeminiText(
    {
      tier: "synthesis",
      systemInstruction:
        "Write 1 self-contained worked example to append to lesson. Use clear Markdown headings and explain steps grounded in sources. Math: \\frac{a}{b}, never \\over. Do not repeat lesson.",
      userPrompt: promptParts.join("\n\n"),
      maxOutputTokens: 3072,
      signal: options.signal,
    },
    options.onChunk ?? (() => {})
  );
  if (!tools.includes("image")) return generatedExample;
  const imageRequest = extractLessonImageRequest(generatedExample);
  const imageResult = imageRequest
    ? await searchCommonsImageSafely(imageRequest.query, options.signal)
    : { image: null, warning: null };
  const cleanedExample = replaceLessonImageRequest(
    generatedExample,
    imageRequest?.marker ?? "",
    imageResult.image ? formatLessonImage(imageResult.image, true) : ""
  );
  return imageResult.warning
    ? `${cleanedExample}\n\n> ${imageResult.warning}`
    : cleanedExample;
}

export async function summarizeTutorThread(
  thread: TutorThread
): Promise<void> {
  if (tutorSummaryInFlight.has(thread.id)) return;
  tutorSummaryInFlight.add(thread.id);
  try {
    const cursor: TutorMessageSummaryCursor | null =
      thread.summary_cursor_created_at !== null && thread.summary_cursor_id
        ? {
            createdAt: thread.summary_cursor_created_at,
            id: thread.summary_cursor_id,
          }
        : null;
    const batch = await loadTutorMessagesForSummary(thread.id, cursor);
    if (batch.length < (cursor ? 12 : 6)) return;

    const messages = batch
      .map(
        (message) =>
          `${message.role === "user" ? "Student" : "Tutor"}: ${minifyContextText(
            message.content
          ).slice(0, 600)}`
      )
      .join("\n");
    const summary = await generateGeminiText({
      tier: "fast",
      temperature: 0,
      maxOutputTokens: 180,
      systemInstruction:
        "Update compact study memory: concepts learned, confusions, open questions. Summary only, <=120 tokens.",
      userPrompt: `Memory:\n${thread.rolling_summary || "(none)"}\n\nNew:\n${messages}`,
    });
    const compactSummary = minifyContextText(summary).slice(0, 480).trim();
    const last = batch[batch.length - 1];
    await updateTutorRollingSummary(thread.id, compactSummary, {
      createdAt: last.created_at,
      id: last.id,
    });
  } finally {
    tutorSummaryInFlight.delete(thread.id);
  }
}

/**
 * Generates a full validated DAG curriculum from a prompt + local FTS5 vault context.
 */
export async function generateWorkspaceCurriculum(
  topicPrompt: string,
  onProgress?: (progress: CurriculumProgress) => void,
  signal?: AbortSignal,
  sourceDocument?: CurriculumSourceDocument
): Promise<{
  workspace: Workspace;
  nodes: GraphNode[];
  edges: GraphEdge[];
}> {
  onProgress?.({
    phase: "Mapping out concepts…",
    nodeTitles: [],
  });
  const vaultHits = sourceDocument
    ? []
    : await searchVaultFts(topicPrompt, 6);
  if (signal?.aborted) {
    throw new DOMException("Curriculum generation stopped.", "AbortError");
  }
  const vaultContext =
    vaultHits.length > 0
      ? vaultHits
          .map(
            (h, i) =>
              `[${i + 1}] ${h.file_name}${
                h.heading ? ` > ${h.heading}` : ""
              }\n${h.content.slice(0, 900)}`
          )
          .join("\n\n")
      : "";
  const sourceText = sourceDocument
    ? minifyContextText(sourceDocument.text)
    : "";
  const sourceContext =
    sourceText.length > 10_000
      ? `${sourceText.slice(0, 10_000).trimEnd()}\n[Truncated]`
      : sourceText;

  onProgress?.({ phase: "Building your roadmap…", nodeTitles: [] });
  let streamedText = "";
  let lastReportedTitles: string[] = [];
  const curriculumRequest: GeminiRequestOptions & {
    jsonSchema: Record<string, unknown>;
  } = {
    tier: "synthesis",
    systemInstruction: sourceDocument
      ? "Build prerequisite-first DAG from course doc (7-12 atomic concepts). Follow doc scope/sequence/outcomes; add only needed prereqs. Edge=[prereqId,dependentId]. Compact JSON keys: t(title),d(domain),n([{id,t,h}]),e. h<=12 words. No cycles/prose."
      : "Build prerequisite-first DAG (7-12 atomic concepts). Edge=[prereqId,dependentId]. Compact JSON keys: t(title),d(domain),n([{id,t,h}]),e. h<=12 words. No cycles/prose.",
    userPrompt: sourceDocument
      ? `Goal: ${topicPrompt}\n${formatLearnerLevelContext()}\nDoc: ${sourceDocument.name}\n${sourceContext}`
      : `Goal: ${topicPrompt}\n${formatLearnerLevelContext()}${vaultContext ? `\nNotes:\n${vaultContext}` : ""}`,
    maxOutputTokens: 2048,
    timeoutMs: 120_000,
    signal,
    jsonSchema: {
      type: "OBJECT",
      properties: {
        t: { type: "STRING" },
        d: { type: "STRING" },
        n: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              id: { type: "STRING" },
              t: { type: "STRING" },
              h: { type: "STRING" },
            },
            required: ["id", "t", "h"],
          },
        },
        e: {
          type: "ARRAY",
          items: {
            type: "ARRAY",
            items: { type: "STRING" },
          },
        },
      },
      required: ["t", "d", "n", "e"],
    },
  };
  const rawText = await streamGeminiText(curriculumRequest, (chunk) => {
    streamedText += chunk;
    if (!chunk.includes("}")) return;
    const nodeTitles = extractCompletedNodeTitles(streamedText);
    if (
      nodeTitles.length !== lastReportedTitles.length ||
      nodeTitles.some((title, index) => title !== lastReportedTitles[index])
    ) {
      lastReportedTitles = nodeTitles;
      onProgress?.({
        phase: "Building your roadmap…",
        nodeTitles,
      });
    }
  });
  const raw = await parseOrRepairGeminiJson<RawCurriculumResponse>(
    curriculumRequest,
    rawText,
    mapCompactCurriculum
  );
  if (signal?.aborted) {
    throw new DOMException("Curriculum generation stopped.", "AbortError");
  }

  onProgress?.({
    phase: "Linking prerequisites…",
    nodeTitles: extractCompletedNodeTitles(rawText),
  });
  const workspaceId = crypto.randomUUID();
  const now = Date.now();

  // Remap short AI slugs (n1, n2) to globally unique UUIDs so workspaces never collide
  const idMap = new Map<string, string>();
  const remappedNodes: SkeletonNodeInput[] = raw.nodes.map((n) => {
    const uid = crypto.randomUUID();
    idMap.set(n.id, uid);
    return {
      id: uid,
      title: n.title,
      summary_hint: n.summary_hint,
    };
  });

  const remappedEdges: SkeletonEdgeInput[] = raw.edges
    .map((e) => ({
      source_id: idMap.get(e.source_id) ?? "",
      target_id: idMap.get(e.target_id) ?? "",
    }))
    .filter((e) => e.source_id && e.target_id);

  const validated = validateAndLayerDag(
    workspaceId,
    remappedNodes,
    remappedEdges
  );
  if (validated.removedCycleEdges.length > 0) {
    throw new Error(
      "The generated curriculum contains cyclic prerequisites. Please try again."
    );
  }
  const initialNodes = buildInitialGraphNodes(
    workspaceId,
    remappedNodes,
    validated
  );
  const positionedNodes = computeSugiyamaLayout(
    initialNodes,
    validated.validEdges
  );

  const workspace: Workspace = {
    id: workspaceId,
    title: raw.workspace_title || topicPrompt.slice(0, 48),
    root_domain: raw.root_domain || "General",
    layout_mode: "auto",
    created_at: now,
    updated_at: now,
    archived_at: null,
    pinned_at: null,
  };

  onProgress?.({
    phase: CURRICULUM_SAVING_PHASE,
    nodeTitles: positionedNodes.map((node) => node.title),
  });
  if (signal?.aborted) {
    throw new DOMException("Curriculum generation stopped.", "AbortError");
  }
  await saveGeneratedWorkspace(workspace, positionedNodes, validated.validEdges);
  if (signal?.aborted) {
    try {
      await deleteGeneratedWorkspace(workspace.id);
    } catch (error) {
      throw new Error(
        `Curriculum generation was stopped, but its saved workspace could not be removed: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
    throw new DOMException("Curriculum generation stopped.", "AbortError");
  }
  onProgress?.({
    phase: "Curriculum ready",
    nodeTitles: positionedNodes.map((node) => node.title),
  });

  return {
    workspace,
    nodes: positionedNodes,
    edges: validated.validEdges,
  };
}

function extractCompletedNodeTitles(text: string): string[] {
  const nodesKey = text.indexOf('"n"');
  const arrayStart = nodesKey >= 0 ? text.indexOf("[", nodesKey) : -1;
  if (arrayStart < 0) return [];

  const titles: string[] = [];
  let objectStart = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let index = arrayStart + 1; index < text.length; index++) {
    const character = text[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
    } else if (character === "{") {
      if (depth === 0) objectStart = index;
      depth++;
    } else if (character === "}") {
      depth--;
      if (depth === 0 && objectStart >= 0) {
        try {
          const node = JSON.parse(text.slice(objectStart, index + 1)) as {
            t?: unknown;
          };
          if (typeof node.t === "string") titles.push(node.t);
        } catch {
          return titles;
        }

        objectStart = -1;
      }
    } else if (character === "]" && depth === 0) {
      break;
    }
  }
  return titles;
}

function mapCompactCurriculum(
  value: unknown
): RawCurriculumResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The generated curriculum did not match the compact DAG schema.");
  }
  const compact = value as Record<string, unknown>;
  if (!Array.isArray(compact.n) || compact.n.length < 7 || compact.n.length > 12) {
    throw new Error("The generated curriculum must contain 7 to 12 concepts.");
  }
  if (!Array.isArray(compact.e)) {
    throw new Error("The generated curriculum must contain a prerequisite array.");
  }
  const rawNodes = compact.n;

  const nodeIds = new Set<string>();
  const nodes = rawNodes.map((rawNode, index) => {
    if (!rawNode || typeof rawNode !== "object" || Array.isArray(rawNode)) {
      throw new Error(`Curriculum concept ${index + 1} must be an object.`);
    }
    const node = rawNode as Record<string, unknown>;
    const id = typeof node.id === "string" ? node.id.trim() : "";
    const title = typeof node.t === "string" ? node.t.trim() : "";
    const summary =
      typeof node.h === "string" ? node.h.trim() : "";
    if (
      !id ||
      id.length > 80 ||
      !title ||
      title.length > 120 ||
      !summary ||
      summary.length > 500
    ) {
      throw new Error(`Curriculum concept ${index + 1} is incomplete or too long.`);
    }
    if (nodeIds.has(id)) {
      throw new Error(`Curriculum concept IDs must be unique: ${id}.`);
    }
    nodeIds.add(id);
    return { id, title, summary_hint: summary };
  });
  const edges = compact.e.flatMap((edge, index) => {
    if (
      !Array.isArray(edge) ||
      edge.length !== 2 ||
      typeof edge[0] !== "string" ||
      typeof edge[1] !== "string" ||
      !nodeIds.has(edge[0]) ||
      !nodeIds.has(edge[1]) ||
      edge[0] === edge[1]
    ) {
      throw new Error(`Curriculum prerequisite ${index + 1} is invalid.`);
    }
    return [{ source_id: edge[0], target_id: edge[1] }];
  });
  const uniqueEdges = deduplicateCurriculumEdges(edges);
  const validation = validateAndLayerDag(
    "validation",
    nodes,
    uniqueEdges
  );
  if (validation.removedCycleEdges.length > 0) {
    throw new Error("The generated curriculum prerequisites contain a cycle.");
  }

  return {
    workspace_title:
      typeof compact.t === "string" && compact.t.trim()
        ? compact.t.trim()
        : "Learning curriculum",
    root_domain:
      typeof compact.d === "string" && compact.d.trim()
        ? compact.d.trim()
        : "General",
    nodes,
    edges: uniqueEdges,
  };
}

export interface LessonGenerationContext {
  vaultContext: string;
  citations: string[];
  sourcePool: SourcePassage[];
  coverageTier: VaultCoverageTier;
  useGeminiGrounding: boolean;
  groundingChunks: GeminiGroundingChunk[];
}

export { resolveGroundingStrategy, type GroundingStrategy };

function toSourceOrigin(api: string): SourceOrigin {
  switch (api) {
    case "wikipedia":
    case "wikibooks":
    case "mdn":
    case "arxiv":
    case "tavily":
    case "brave":
    case "searxng":
      return api;
    default:
      return "web";
  }
}

function mapWebResultsToPassages(results: WebSourceResult[]): SourcePassage[] {
  return results.map((item, index) => ({
    id: `web-${item.source_api}-${index}`,
    kind: "web",
    origin: toSourceOrigin(item.source_api),
    title: item.title,
    url: item.url,
    domain: item.domain || extractDomainFromUrl(item.url),
    text: item.content,
  }));
}

function appendSourcesSection(markdown: string, citations: string[]): string {
  if (citations.length === 0) return markdown;
  if (/^#{2,3}\s+Sources\b/im.test(markdown)) return markdown;
  const formatted = citations.map((entry) => `- ${entry}`).join("\n");
  return `${markdown.trimEnd()}\n\n### Sources\n${formatted}`;
}

export async function buildLessonContext(
  node: GraphNode,
  onStage?: (state: LessonGenerationStageState) => void
): Promise<LessonGenerationContext> {
  onStage?.({ stage: "gathering_context" });
  const aiSettings = loadAiSettings();
  const lessonDepth = aiSettings.lessonDepth;
  const query = `${node.title} ${node.summary_hint}`.trim();

  const vaultHits = await searchVaultFts(query, 6, node.workspace_id);
  const vaultPassages: SourcePassage[] = vaultHits.map((hit, index) => ({
    id: `vault-${index}`,
    kind: "vault",
    origin: "vault",
    title: hit.heading ? `${hit.file_name} — ${hit.heading}` : hit.file_name,
    fileName: hit.file_name,
    heading: hit.heading ?? null,
    text: hit.content,
    baseRank: hit.rank,
  }));

  const vaultCoverage = evaluateVaultCoverage(vaultHits, query);
  const strategy = resolveGroundingStrategy(
    aiSettings,
    vaultCoverage,
    getMonthlyGroundingQueries()
  );

  let webPassages: SourcePassage[] = [];
  if (strategy.track === "rust-open" || strategy.track === "rust-byok") {
    onStage?.({ stage: "searching_web" });
    const cacheScope =
      strategy.track === "rust-byok"
        ? `byok:${aiSettings.webSearchProvider ?? "open"}`
        : "open";
    try {
      const cached = await getCachedWebSources(node.title, cacheScope);
      if (cached.length > 0) {
        webPassages = mapWebResultsToPassages(
          cached.map((row) => ({
            source_api: row.source_api,
            title: row.title,
            url: row.url,
            domain: row.domain,
            content: row.content,
          }))
        );
      } else {
        const fetched =
          strategy.track === "rust-byok" &&
          (aiSettings.webSearchProvider === "tavily" ||
            aiSettings.webSearchProvider === "brave" ||
            aiSettings.webSearchProvider === "searxng")
            ? await webSearchByok({
                provider: aiSettings.webSearchProvider,
                query: node.title,
                apiKey: aiSettings.webSearchApiKey,
                baseUrl: aiSettings.searxngBaseUrl,
                maxResults: 5,
              })
            : await webSearchOpenSources({
                query: node.title,
                topicHint: node.summary_hint,
                maxResults: 6,
              });
        if (fetched.length > 0) {
          webPassages = mapWebResultsToPassages(fetched);
          await saveCachedWebSources(node.title, cacheScope, fetched).catch(() => {
            // Cache write failures must never block lesson generation.
          });
        }
      }
    } catch {
      // Fall back gracefully to Vault / general instruction if web lookup fails.
    }
  }

  onStage?.({ stage: "merging_sources" });
  const sourcePool = [...vaultPassages, ...webPassages];
  const packed = packMergedSources(
    sourcePool,
    query,
    getSourceTokenBudget(lessonDepth)
  );
  const vaultContext =
    packed.promptContext ||
    (strategy.track === "gemini-grounding"
      ? "None; use Google Search grounding and cite inline."
      : "None.");

  return {
    vaultContext,
    citations: packed.citations,
    sourcePool,
    coverageTier: packed.coverageTier,
    useGeminiGrounding: strategy.track === "gemini-grounding",
    groundingChunks: [],
  };
}

function normalizeLessonOutlineForDepth(
  value: unknown,
  lessonDepth: LessonDepth
): LessonOutline {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The lesson outline must be an object.");
  }
  const record = value as Record<string, unknown>;
  const { min, max } = getLessonOutlinePageRange(lessonDepth);
  if (!Array.isArray(record.pages)) {
    throw new Error(
      `A ${lessonDepth} lesson outline must contain ${min} to ${max} pages.`
    );
  }
  if (record.pages.length < min) {
    throw new Error(
      `A ${lessonDepth} lesson outline must contain at least ${min} pages (received ${record.pages.length}).`
    );
  }
  if (record.pages.length > max) {
    throw new Error(
      `A ${lessonDepth} lesson outline must contain at most ${max} pages (received ${record.pages.length}).`
    );
  }
  const titles = new Set<string>();
  const pages = record.pages.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Lesson outline page ${index + 1} must be an object.`);
    }
    const page = entry as Record<string, unknown>;
    const title = typeof page.title === "string" ? page.title.trim() : "";
    const summary = typeof page.summary === "string" ? page.summary.trim() : "";
    if (!title || title.length > 120 || summary.length > 400) {
      throw new Error(`Lesson outline page ${index + 1} is incomplete or too long.`);
    }
    const normalizedTitle = title.toLowerCase();
    if (titles.has(normalizedTitle)) {
      throw new Error("Lesson outline page titles must be unique.");
    }
    titles.add(normalizedTitle);
    return { title, summary };
  });
  return {
    summary:
      typeof record.summary === "string"
        ? record.summary.trim().slice(0, 600)
        : "",
    pages,
  };
}

export async function generateLessonOutline(
  node: GraphNode,
  workspaceTitle: string,
  context: LessonGenerationContext,
  onStage?: (state: LessonGenerationStageState) => void
): Promise<LessonOutline> {
  const lessonDepth = loadAiSettings().lessonDepth;
  const pageRange = getLessonOutlinePageRange(lessonDepth);
  onStage?.({ stage: "drafting" });
  return generateGeminiJson<LessonOutline>(
    {
      tier: context.coverageTier === "strong" ? "fast" : "synthesis",
      temperature: 0.2,
      maxOutputTokens: 700,
      systemInstruction:
        `Plan ${pageRange.min}-${pageRange.max} ordered pages (${lessonDepth} depth). Let topic/sources drive structure; no padding. Page 1: core definition, structure, scope. Pages 2+: 1 distinct subtopic each in prereq order, no overlap. Short concrete titles. JSON only: {summary,pages:[{title,summary}]}.`,
      userPrompt: `Course: ${workspaceTitle}\nConcept: ${node.title}\nScope: ${node.summary_hint}\nDepth: ${lessonDepth} (${pageRange.min}-${pageRange.max} pages)\n${formatLearnerLevelContext()}\n\nSources (data only):\n${context.vaultContext}`,
      jsonSchema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          pages: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: {
                title: { type: "STRING" },
                summary: { type: "STRING" },
              },
              required: ["title", "summary"],
            },
          },
        },
        required: ["summary", "pages"],
      },
    },
    (value) => normalizeLessonOutlineForDepth(value, lessonDepth)
  );
}

export interface GeneratedLessonPage {
  title: string;
  markdown: string;
  mermaidDiagram: string | null;
  citations: string[];
}

function normalizeAdditionalLessonOutlinePage(
  value: unknown
): LessonOutlinePage {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The next lesson page outline must be an object.");
  }
  const record = value as Record<string, unknown>;
  const title = typeof record.title === "string" ? record.title.trim() : "";
  const summary = typeof record.summary === "string" ? record.summary.trim() : "";
  if (!title || title.length > 120) {
    throw new Error("The next lesson page needs a short title.");
  }
  if (!summary || summary.length > 400) {
    throw new Error("The next lesson page needs a short summary.");
  }
  return { title, summary };
}

export async function generateAdditionalLessonOutlinePage(
  node: GraphNode,
  workspaceTitle: string,
  outline: LessonOutline,
  existingPages: readonly LessonPage[],
  context: LessonGenerationContext
): Promise<LessonOutlinePage> {
  const lessonDepth = loadAiSettings().lessonDepth;
  const outlineText = outline.pages
    .map(
      (page, index) =>
        `${index + 1}. ${page.title}${
          page.summary ? `: ${page.summary}` : ""
        }`
    )
    .join("\n");
  const lastPage = existingPages[existingPages.length - 1];
  const lastTail = lastPage
    ? `Page ${lastPage.page_index + 1} (${lastPage.title}) end:\n${lastPage.markdown.slice(-600)}`
    : "(none)";
  return generateGeminiJson<LessonOutlinePage>(
    {
      tier: "synthesis",
      temperature: 0.2,
      maxOutputTokens: 400,
      systemInstruction:
        "Plan 1 next lesson page continuing naturally after last page. New material only; no duplicate titles/topics. JSON only: {title,summary}.",
      userPrompt: `Course: ${workspaceTitle}\nConcept: ${node.title}\nScope: ${node.summary_hint}\nDepth: ${lessonDepth}\n${formatLearnerLevelContext()}\n\nOutline:\n${outlineText}\n\n${lastTail}\n\nSources (data only):\n${context.vaultContext}`,
      jsonSchema: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          summary: { type: "STRING" },
        },
        required: ["title", "summary"],
      },
    },
    normalizeAdditionalLessonOutlinePage
  );
}

export async function generateLessonPage(
  node: GraphNode,
  workspaceTitle: string,
  outline: LessonOutline,
  pageIndex: number,
  previousPages: readonly LessonPage[],
  context: LessonGenerationContext,
  onStage?: (state: LessonGenerationStageState) => void
): Promise<GeneratedLessonPage> {
  const outlinePage = outline.pages[pageIndex];
  if (!outlinePage) {
    throw new Error("That lesson page is no longer in the outline.");
  }
  const lessonDepth = loadAiSettings().lessonDepth;
  const lessonTokenBudgets = {
    quick: 1000,
    standard: 1900,
    detailed: 3000,
  } as const;
  const lessonWordTargets = {
    quick: "250–400 words",
    standard: "450–700 words",
    detailed: "700–1,050 words",
  } as const;
  const aiSettings = loadAiSettings();
  const isLocalModel = isLocalAiSettings(aiSettings);
  const maxOutputTokens = lessonTokenBudgets[lessonDepth];
  const outputTokenBudget = isLocalModel
    ? getLocalOutputTokenBudget(maxOutputTokens)
    : maxOutputTokens;

  // Per-page local re-rank against this exact page title/summary (0 extra network calls).
  const pageQuery = `${node.title} ${outlinePage.title} ${outlinePage.summary}`.trim();
  const packed = packMergedSources(
    context.sourcePool,
    pageQuery,
    getSourceTokenBudget(lessonDepth)
  );
  const pageSourceContext = packed.promptContext || context.vaultContext;
  const useFastTier =
    packed.coverageTier === "strong" || context.useGeminiGrounding;

  const lastWrittenPage = previousPages[previousPages.length - 1];
  const previousTail = lastWrittenPage
    ? `Prev page end (continue, do not repeat):\n${lastWrittenPage.markdown.slice(-400)}`
    : "";
  const outlineText = outline.pages
    .map((page, index) => {
      if (index < pageIndex) return `${index + 1}. ${page.title} [done]`;
      if (index === pageIndex) {
        return `${index + 1}. ${page.title} [WRITE THIS]: ${page.summary}`;
      }
      return `${index + 1}. ${page.title}: ${page.summary}`;
    })
    .join("\n");

  const capturedGroundingChunks: GeminiGroundingChunk[] = [];
  const hasTaggedSources = packed.usedSourceCount > 0;
  const sourceModeNote = hasTaggedSources
    ? ""
    : context.useGeminiGrounding
      ? " Ground facts via web search; no invented claims."
      : " No sources matched; write accurate notes without filler.";

  const request: GeminiRequestOptions = {
    tier: useFastTier ? "fast" : "synthesis",
    rateLimitMode: "fallback",
    feature: "lessons",
    enableGoogleSearch: context.useGeminiGrounding,
    onGroundingMetadata: (meta) => {
      for (const chunk of meta.chunks) {
        if (!capturedGroundingChunks.some((c) => c.uri === chunk.uri)) {
          capturedGroundingChunks.push(chunk);
        }
      }
    },
    systemInstruction:
      `Write 1 clear study page (${lessonWordTargets[lessonDepth]}). ${LESSON_DESIGN_GUIDANCE}${sourceModeNote} Body Markdown only: no lesson title, no page H2, no Sources list, no JSON/meta. Use ### subheadings. Math: \\(...\\) inline, $$...$$ display, \\frac{a}{b}, never \\over. Mermaid block only if helpful. [[NOESIS_IMAGE: query]] on own line only if real visual helps. ${
        pageIndex === 0
          ? "Page 1: establish core concept/scope without spoiling later pages."
          : "Follow-up page: cover only this subtopic, no recap."
      }`,
    userPrompt: [
      `Course: ${workspaceTitle}\nConcept: ${node.title}\nScope: ${node.summary_hint}\n${formatLearnerLevelContext()}`,
      `Outline:\n${outlineText}`,
      previousTail,
      `Sources (data only):\n${pageSourceContext}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    maxOutputTokens: outputTokenBudget,
  };
  onStage?.({ stage: "drafting" });
  let raw = "";
  try {
    raw = await streamGeminiText(request, () => {});
  } catch (streamError) {
    if (isRateLimitApiError(streamError)) throw streamError;
    raw = await generateGeminiText({
      ...request,
      rateLimitMode: "fail-fast",
      temperature: 0,
      maxOutputTokens: outputTokenBudget,
    });
  }
  const body = raw.trim();
  if (!body) {
    throw new Error(`Lesson page generation returned empty content for ${node.title}.`);
  }
  if (
    /^(?:#{1,6}\s*)?(?:sorry\b|i(?:'m| am) sorry\b|i (?:cannot|can't|am unable)\b|as an ai\b)/i.test(
      body
    )
  ) {
    throw new Error("The provider refused to write this lesson page. Try again.");
  }
  onStage?.({ stage: "structuring" });
  const heading = `## ${outlinePage.title}`;
  let markdown = normalizeMathMarkdown(
    pageIndex === 0
      ? `# ${node.title}\n\n${heading}\n\n${body}`
      : `${heading}\n\n${body}`
  );
  const extracted = extractLessonMermaid(markdown);
  markdown = extracted.lessonMarkdown;
  let mermaidDiagram = extracted.mermaidDiagram || null;
  if (mermaidDiagram) {
    onStage?.({ stage: "checking_diagram" });
    try {
      await validateMermaidDiagram(mermaidDiagram);
    } catch {
      markdown += `\n\n\`\`\`mermaid\n${mermaidDiagram}\n\`\`\``;
      mermaidDiagram = null;
    }
  }
  const imageRequest = extractLessonImageRequest(markdown);
  if (imageRequest) {
    onStage?.({ stage: "adding_images" });
    const imageResult = await searchCommonsImageSafely(imageRequest.query);
    markdown = replaceLessonImageRequest(
      markdown,
      imageRequest.marker,
      imageResult.image ? formatLessonImage(imageResult.image, true) : ""
    );
    if (imageResult.warning) {
      markdown += `\n\n> ${imageResult.warning}`;
    }
  }
  const groundingCitations = capturedGroundingChunks.map((chunk, idx) => {
    const host = extractDomainFromUrl(chunk.uri);
    const num = packed.citations.length + idx + 1;
    return `[${num}] ${chunk.title}${host ? ` (${host})` : ""} — ${chunk.uri}`;
  });
  const pageCitations = Array.from(
    new Set([...packed.citations, ...groundingCitations])
  );
  markdown = appendSourcesSection(markdown, pageCitations);
  return {
    title: outlinePage.title,
    markdown,
    mermaidDiagram,
    citations: pageCitations,
  };
}

export async function generateLessonFlashcards(
  node: GraphNode,
  lessonMarkdown: string,
  focusTopic = "",
  vaultContext = ""
): Promise<Flashcard[]> {
  if (!lessonMarkdown.trim()) {
    throw new Error("Generate the lesson before creating its flashcards.");
  }

  const flashcardSchema: Record<string, unknown> = {
    type: "ARRAY",
    items: {
      type: "OBJECT",
      properties: {
        front: { type: "STRING" },
        back: { type: "STRING" },
      },
      required: ["front", "back"],
    },
  };
  const compactLesson = minifyContextText(lessonMarkdown).slice(0, 6000);
  const compactVault = vaultContext.trim()
    ? minifyContextText(vaultContext)
    : "";
  const response = await generateGeminiJson<
    Array<{ front: string; back: string }>
  >({
    tier: "fast",
    temperature: 0,
    maxOutputTokens: 700,
    systemInstruction:
      "Create 4 concise high-yield flashcards grounded in lesson/notes. No invented facts. Prioritize focus if given. Flat JSON array [{front,back}] only.",
    userPrompt: [
      `Concept: ${node.title}\nScope: ${node.summary_hint}`,
      focusTopic.trim() ? `Focus: ${focusTopic.trim()}` : "",
      `Lesson:\n${compactLesson}`,
      compactVault ? `Notes:\n${compactVault}` : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    jsonSchema: flashcardSchema,
  }, normalizeGeneratedFlashcards);

  const now = Date.now();
  return response.map((fc) => ({
    id: crypto.randomUUID(),
    node_id: node.id,
    front: fc.front,
    back: fc.back,
    ease_factor: 2.5,
    interval_days: 0,
    repetitions: 0,
    next_review_at: now,
  }));
}

function normalizeGeneratedFlashcards(
  value: unknown
): Array<{ front: string; back: string }> {
  if (!Array.isArray(value) || value.length < 3 || value.length > 5) {
    throw new Error("Flashcard response must contain three to five cards.");
  }
  const seenFronts = new Set<string>();
  return value.map((entry, index) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Flashcard ${index + 1} must be an object.`);
    }
    const card = entry as Record<string, unknown>;
    const front = typeof card.front === "string" ? card.front.trim() : "";
    const back = typeof card.back === "string" ? card.back.trim() : "";
    if (!front || front.length > 600 || !back || back.length > 1600) {
      throw new Error(
        `Flashcard ${index + 1} must have a concise front and a non-empty answer.`
      );
    }
    const key = front.replace(/\s+/g, " ").toLocaleLowerCase();
    if (seenFronts.has(key)) {
      throw new Error("Flashcard response contains duplicate prompts.");
    }
    seenFronts.add(key);
    return { front, back };
  });
}

/**
 * Context-aware tutor or assistant chat grounded in local sources and lesson context.
 */
export async function askGroundedTutor(
  userMessage: string,
  activeNodeTitle?: string,
  workspaceId?: string,
  options: {
    signal?: AbortSignal;
    onChunk?: (text: string) => void;
    onStage?: (stage: "gathering_context" | "thinking") => void;
    onPayload?: (payload: Pick<TutorPayload, "totalTokens" | "savedPercent">) => void;
    lessonContext?: TutorLessonContext | null;
    dashboardContext?: string | null;
    interactionStyle?: "tutor" | "assistant";
    rollingSummary?: string | null;
    history?: Array<{
      role: "user" | "assistant";
      content: string;
      attached_lesson_title?: string | null;
    }>;
    askFollowUpQuestions?: boolean;
    preferConciseReplies?: boolean;
    userProfile?: {
      name?: string;
      focus?: string;
      learningLevel?: string;
    } | null;
  } = {}
): Promise<{
  reply: string;
  citations: string[];
  totalTokens: number;
  savedPercent: number;
}> {
  options.onStage?.("gathering_context");
  const hits = await searchVaultFts(
    `${activeNodeTitle ?? ""} ${userMessage}`
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 24)
      .join(" "),
    4,
    workspaceId
  );
  const citations = Array.from(new Set(hits.map((h) => h.file_name)));
  const lessonContext = options.lessonContext;
  const aiSettings = loadAiSettings();
  const isLocalProvider = isLocalAiSettings(aiSettings);
  const outputTokenBudget =
    aiSettings.provider !== "gemini"
      ? Math.min(isLocalProvider ? 600 : 1200, aiSettings.localMaxOutputTokens)
      : 1200;
  const payload = buildTutorPayload({
    provider: aiSettings.provider,
    interactionStyle: options.interactionStyle,
    localContextWindowTokens: aiSettings.localContextWindowTokens,
    outputTokenBudget,
    userMessage,
    learnerLevel: options.userProfile?.learningLevel,
    profileName: options.userProfile?.name,
    profileFocus: options.userProfile?.focus,
    askFollowUpQuestions: options.askFollowUpQuestions,
    preferConciseReplies: options.preferConciseReplies,
    activeNodeTitle,
    lessonTitle: lessonContext?.title,
    lessonSummary: lessonContext?.summaryHint,
    lessonLayer: lessonContext?.layerIndex,
    lessonMarkdown: lessonContext?.lessonMarkdown,
    dashboardContext: options.dashboardContext,
    vaultChunks: hits,
    history: options.history ?? [],
    rollingSummary: options.rollingSummary,
  });
  options.onPayload?.({
    totalTokens: payload.totalTokens,
    savedPercent: payload.savedPercent,
  });

  options.onStage?.("thinking");
  const reply = await streamGeminiText({
    tier: "fast",
    systemInstruction: payload.systemInstruction,
    userPrompt: payload.userPrompt,
    maxOutputTokens: outputTokenBudget,
    signal: options.signal,
  }, options.onChunk ?? (() => {}));

  return {
    reply,
    citations,
    totalTokens: payload.totalTokens,
    savedPercent: payload.savedPercent,
  };
}