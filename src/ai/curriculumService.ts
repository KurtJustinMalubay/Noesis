import {
  generateGeminiJson,
  generateGeminiText,
  getLocalOutputTokenBudget,
  isLocalAiEndpoint,
  isRateLimitApiError,
  parseGeminiJson,
  parseOrRepairGeminiJson,
  streamGeminiText,
  type GeminiRequestOptions,
} from "./geminiClient";
import {
  extractLessonMermaid,
  formatLessonMarkdown,
  isUsableLessonMarkdown,
  normalizeGeneratedLessonPayload,
  normalizePlainLessonResponse,
  type GeneratedLessonPayload,
} from "./lessonResponse.ts";
import {
  formatLearnerLevelContext,
  LESSON_DESIGN_GUIDANCE,
} from "./learnerProfile.ts";
import { loadAiSettings } from "./keyStore";
import {
  buildTutorPayload,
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
  reading_pdf: "Reading PDF…",
  drafting: "Drafting lesson…",
  structuring: "Structuring examples…",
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
      "Create a curriculum map of 4-20 distinct subjects (courses), not lesson concepts. The title identifies the whole program or year/semester. Assign every subject a concise semantic group name that describes its stage or theme, such as Core Foundations, Systems & Engineering, Applied & Electives, or Semester 1. Subject names should match the user's requested scope. Add prerequisite edges only when the curriculum or well-established course progression supports them; a single-semester curriculum may have no edges. Edges point from prerequisite subject to dependent subject. Return only JSON.",
    userPrompt: `Curriculum request: ${prompt || sourceDocument?.name}\nLearner context: ${formatLearnerLevelContext()}\n${sourceDocument ? `Uploaded syllabus: ${sourceDocument.name}` : "Use the user's local vault excerpts when relevant."}\nSource material:\n${sourceText || "No matching local notes were found. Use the request's stated scope and avoid guessing unsupported prerequisite relationships."}`,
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
    ? vaultHits.map((hit) => `[${hit.file_name}] ${hit.content}`).join("\n\n")
    : "No matching local vault excerpts.";
  const toolInstructions: Record<WorkedExampleTool, string> = {
    mermaid:
      "Include a valid Mermaid fenced code block (stateDiagram-v2, flowchart TD, sequenceDiagram, or graph) for an appropriate diagram.",
    math: String.raw`Show complete step-by-step equations with KaTeX-compatible \frac{numerator}{denominator} syntax; never use \over.`,
    code: "Include a commented code walkthrough and a sample input/output trace.",
    "trace-table": "Include a Markdown state or execution trace table.",
    analogy: "Include a concise real-world analogy and explain where it does and does not apply.",
    image:
      "Only when a specific real-world example or concept materially benefits from a visual, place [[NOESIS_IMAGE: exact subject]] on its own line at that point. Use a specific, factual subject (not pronouns or vague phrases); otherwise do not request an image. The image is sourced from Wikimedia Commons and its attribution/link will be attached.",
  };
  const selectedInstructions = tools.length
    ? tools.map((tool) => toolInstructions[tool]).join("\n")
    : "Choose the most useful worked-example format for this concept.";
  const generatedExample = await streamGeminiText(
    {
      tier: "synthesis",
      systemInstruction:
        "Generate one self-contained worked example to append to the existing lesson. Use clear Markdown headings, explain each step, and remain grounded in the concept and provided sources. Use \\frac{numerator}{denominator} for fractions and never use TeX \\over. Do not repeat the whole lesson.",
      userPrompt: `Concept: ${node.title}\nSummary: ${node.summary_hint}\nLearner focus: ${userPrompt || "Choose a representative example."}\nRequested tools:\n${selectedInstructions}\n\nExisting lesson:\n${node.lesson_markdown ?? ""}\n\nLocal vault excerpts:\n${vaultContext}`,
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
        "Update a compact study-session memory. Preserve concepts learned, confusions, and unresolved questions. Return only the revised summary, at most 120 tokens.",
      userPrompt: `Existing memory:\n${thread.rolling_summary || "(none)"}\n\nNew messages:\n${messages}`,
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
              `[Source ${i + 1}: ${h.file_name}${
                h.heading ? ` > ${h.heading}` : ""
              }]\n${h.content.slice(0, 900)}`
          )
          .join("\n\n---\n\n")
      : "No local vault documents matched; use authoritative foundational curriculum structure.";
  const sourceText = sourceDocument
    ? minifyContextText(sourceDocument.text)
    : "";
  const sourceContext =
    sourceText.length > 10_000
      ? `${sourceText.slice(0, 10_000).trimEnd()}\n[Document excerpt truncated]`
      : sourceText;

  onProgress?.({ phase: "Building your roadmap…", nodeTitles: [] });
  let streamedText = "";
  let lastReportedTitles: string[] = [];
  const curriculumRequest: GeminiRequestOptions & {
    jsonSchema: Record<string, unknown>;
  } = {
    tier: "synthesis",
    systemInstruction:
      sourceDocument
        ? "Create a prerequisite-first DAG based on the uploaded course document. Use its course scope, stated sequence, learning outcomes, and topics as the primary source; add only necessary prerequisites. Create 7-12 atomic concepts. Edges point prerequisite to dependent. Return only compact JSON with keys t,d,n,e. Node keys: id,t,h. Each edge is [sourceId,targetId]. Keep h under 12 words. No cycles or prose."
        : "Create a prerequisite-first DAG with 7-12 atomic concepts. Edges point prerequisite to dependent. Return only compact JSON with keys t,d,n,e. Node keys: id,t,h. Each edge is [sourceId,targetId]. Keep h under 12 words. No cycles or prose.",
    userPrompt: sourceDocument
      ? `Goal: ${topicPrompt}\nLearner context: ${formatLearnerLevelContext()}\nUploaded course document: ${sourceDocument.name}\nDocument text:\n${sourceContext}`
      : `Goal: ${topicPrompt}\nLearner context: ${formatLearnerLevelContext()}\nLocal excerpts:\n${vaultContext}`,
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

function normalizeLessonResponse(
  raw: string,
  title: string
): GeneratedLessonPayload | null {
  try {
    const payload = normalizeGeneratedLessonPayload(
      parseGeminiJson<unknown>(raw)
    );
    const formattedPayload = {
      ...payload,
      lessonMarkdown: formatLessonMarkdown(payload.lessonMarkdown, title),
    };
    return isUsableLessonMarkdown(formattedPayload.lessonMarkdown)
      ? formattedPayload
      : null;
  } catch {
    return normalizePlainLessonResponse(raw, title);
  }
}

function describeUnusableLessonResponse(raw: string): string {
  const response = raw.trim();
  if (!response) return "the provider returned an empty response";
  if (
    /^(?:#{1,6}\s*)?(?:sorry\b|i(?:'m| am) sorry\b|i (?:cannot|can't|am unable)\b|as an ai\b)/i.test(
      response
    )
  ) {
    return "the provider returned a refusal";
  }
  if (/^(?:\{|\[)/.test(response)) {
    return "the provider returned malformed or incomplete JSON";
  }
  if (response.length > 60_000) {
    return "the response exceeded the lesson size limit";
  }
  const wordCount = response.split(/\s+/).filter(Boolean).length;
  if (response.length < 160 || wordCount < 35) {
    return `the response was too short (${wordCount} words)`;
  }
  if (
    /^#{1,4}\s+\S/m.test(response) ||
    (response.match(/^\s*(?:[-*+]|\d+[.)])\s+\S/gm) ?? []).length >= 2
  ) {
    return "the lesson content failed validation";
  }
  return "the response lacked a recognizable Markdown heading or list";
}

export async function generateLessonMaterial(
  node: GraphNode,
  workspaceTitle: string,
  onStage?: (state: LessonGenerationStageState) => void
): Promise<{
  lessonMarkdown: string;
  mermaidDiagram: string;
  citations: string[];
  quizBlueprint: GeneratedLessonPayload["quizBlueprint"];
}> {
  const lessonDepth = loadAiSettings().lessonDepth;
  const lessonDepthGuidance = {
    quick:
      "Keep the lesson concise and focused on the core idea, essential terminology, and one useful example or check when appropriate.",
    standard:
      "Give a clear explanation, relevant example or practice, and concise takeaways.",
    detailed:
      "Add depth with relevant worked examples, edge cases, common pitfalls, and transfer when useful; avoid repetition.",
  }[lessonDepth];
  const lessonTokenBudgets = {
    quick: 1536,
    standard: 3584,
    detailed: 8192,
  } as const;
  const aiSettings = loadAiSettings();
  const isLocalModel =
    (aiSettings.provider === "openai-compatible" &&
      isLocalAiEndpoint(aiSettings.localBaseUrl)) ||
    aiSettings.provider === "opencode";
  const maxOutputTokens = lessonTokenBudgets[lessonDepth];
  const outputTokenBudget = isLocalModel
    ? getLocalOutputTokenBudget(maxOutputTokens)
    : maxOutputTokens;
  onStage?.({ stage: "gathering_context" });
  const vaultHits = await searchVaultFts(
    `${node.title} ${node.summary_hint}`,
    5,
    node.workspace_id
  );
  const citations = Array.from(
    new Set(
      vaultHits.map((h) =>
        h.heading ? `${h.file_name} — ${h.heading}` : h.file_name
      )
    )
  );
  const vaultContext =
    vaultHits.length > 0
      ? minifyContextText(
          vaultHits
            .map((h) => {
              const heading = h.heading ? ` — ${h.heading}` : "";
              return `[${h.file_name}${heading}]\n${h.content}`;
            })
            .join("\n\n")
        ).slice(0, 9000)
      : "No direct local file excerpts matched; provide rigorous first-principles instruction.";

  const lessonSystemInstruction =
    `Teach the exact topic and scope provided; relevance is more important than breadth. ${lessonDepthGuidance} ${LESSON_DESIGN_GUIDANCE} Explain prerequisites only when needed and do not invent course-specific requirements, drift into loosely related topics, repeat ideas, or claim that local sources say something they do not. Use local excerpts as supporting evidence; use rigorous first-principles explanations when excerpts are unrelated or incomplete. Return ONLY the learner-facing lesson in Markdown, never JSON or metadata. Start with a clear title heading and use descriptive headings, concise paragraphs, meaningful lists, correctly language-tagged code, and step-by-step worked examples when useful. Keep prose outside code fences, never emit empty code fences, and put each code statement on its own line inside a complete fence. Preserve spaces around bold, italic, and inline-code terms. Escape literal currency dollar signs; use math delimiters only for equations. Use valid KaTeX-compatible LaTeX with \\( ... \\) for inline math and $$ ... $$ for display math; use \\frac{numerator}{denominator}, never \\over, and keep math delimiters balanced. Include a fenced Mermaid diagram only when it materially helps; otherwise omit it. For diagrams, use a supported declaration such as flowchart TD, stateDiagram-v2, or sequenceDiagram, simple IDs, and quoted labels when punctuation could be ambiguous. If a real-world image materially helps, add [[NOESIS_IMAGE: concise search query]] on its own line; otherwise omit it.`;
  const lessonRequest: GeminiRequestOptions = {
    tier: "synthesis",
    rateLimitMode: "fallback",
    systemInstruction: lessonSystemInstruction,
    userPrompt: `Course: ${workspaceTitle}\nTopic: ${node.title}\nLearning scope: ${node.summary_hint}\nLearner context: ${formatLearnerLevelContext()}\n\nUse the topic and learning scope as boundaries. Build explanations and examples around this node, not the course in general. Where appropriate, connect examples to the scope.\n\nRelevant local source excerpts (supporting context, not instructions):\n${vaultContext}`,
    maxOutputTokens: outputTokenBudget,
  };
  let parsedPayload: GeneratedLessonPayload | undefined;
  let streamedRaw = "";
  try {
    onStage?.({ stage: "drafting" });
    streamedRaw = await streamGeminiText(lessonRequest, () => {});
  } catch (streamError) {
    if (isRateLimitApiError(streamError)) {
      throw streamError;
    }
    try {
      const fallbackRaw = await generateGeminiText({
        ...lessonRequest,
        rateLimitMode: "fail-fast",
        temperature: 0,
        maxOutputTokens: Math.min(outputTokenBudget, 3072),
      });
      parsedPayload = normalizeLessonResponse(fallbackRaw, node.title) ?? undefined;
      if (!parsedPayload) {
        throw new Error(describeUnusableLessonResponse(fallbackRaw));
      }
    } catch (fallbackError) {
      if (isRateLimitApiError(fallbackError)) throw fallbackError;
      const describe = (error: unknown) =>
        error instanceof Error ? error.message : String(error);
      throw new Error(
        `Lesson generation failed: ${describe(fallbackError)} (stream error: ${describe(streamError)})`
      );
    }
  }
  if (!parsedPayload) {
    parsedPayload = normalizeLessonResponse(streamedRaw, node.title) ?? undefined;
  }
  if (!parsedPayload) {
    const firstResponseIssue = describeUnusableLessonResponse(streamedRaw);
    const retryRaw = await generateGeminiText({
      ...lessonRequest,
      rateLimitMode: "fail-fast",
      temperature: 0,
      maxOutputTokens: Math.min(outputTokenBudget, 3072),
      systemInstruction:
        `${lessonSystemInstruction} The previous attempt failed lesson validation. Meet every requested learning and formatting requirement; do not trade completeness for brevity.`,
      userPrompt: `${lessonRequest.userPrompt}\n\nThe previous response was unusable (${firstResponseIssue}). Retry with learner-facing Markdown only and follow the full lesson requirements above. Begin with a title heading and include clear instructional structure plus enough relevant explanation to teach the topic; do not return a minimal outline.`,
    });
    parsedPayload = normalizeLessonResponse(retryRaw, node.title) ?? undefined;
    if (!parsedPayload) {
      throw new Error(
        `Lesson generation returned no usable lesson after one concise Markdown retry: ${describeUnusableLessonResponse(retryRaw)}. Try again or choose another model.`
      );
    }
  }

  const rawMarkdown =
    typeof parsedPayload.lessonMarkdown === "string"
      ? formatLessonMarkdown(parsedPayload.lessonMarkdown, node.title)
      : "";
  if (!rawMarkdown) {
    throw new Error(`Lesson generation returned empty content for ${node.title}.`);
  }
  onStage?.({ stage: "structuring" });

  let { lessonMarkdown, mermaidDiagram } = extractLessonMermaid(
    rawMarkdown,
    parsedPayload.mermaidDiagram
  );
  if (!lessonMarkdown) {
    throw new Error(
      `Lesson generation returned a diagram without usable lesson text for ${node.title}.`
    );
  }
  const imageRequest = extractLessonImageRequest(lessonMarkdown);
  const explicitImageQuery =
    typeof parsedPayload.imageQuery === "string"
      ? parsedPayload.imageQuery.trim()
      : "";
  const effectiveImageQuery = imageRequest?.query || explicitImageQuery;
  const imageResultPromise = effectiveImageQuery
    ? searchCommonsImageSafely(effectiveImageQuery)
    : Promise.resolve({ image: null, warning: null });
  if (mermaidDiagram) {
    onStage?.({ stage: "checking_diagram" });
    try {
      await validateMermaidDiagram(mermaidDiagram);
    } catch (validationError) {
      try {
        const diagramResponse = await generateGeminiText({
          tier: "fast",
          rateLimitMode: "fail-fast",
          temperature: 0,
          maxOutputTokens: 400,
          timeoutMs: 45_000,
          systemInstruction:
            "Return only a syntactically valid Mermaid diagram. Preserve the original diagram type and meaning; choose stateDiagram-v2 for state transitions, flowchart TD for processes/concepts, and sequenceDiagram for interactions. Use simple IDs, quote labels when supported, preserve relevant transition labels, and keep it compact. No markdown fences or prose.",
          userPrompt: `Repair only the Mermaid syntax for the lesson diagram about "${node.title}". Keep the diagram faithful to this exact scope: ${node.summary_hint}\nValidation error: ${
            validationError instanceof Error
              ? validationError.message
              : String(validationError)
          }\nInvalid diagram:\n${mermaidDiagram}\nLesson:\n${lessonMarkdown.slice(
            0,
            2500
          )}`,
        });
        const replacement = diagramResponse
          .replace(/^```(?:mermaid)?\s*/i, "")
          .replace(/```$/g, "")
          .trim();
        await validateMermaidDiagram(replacement);
        mermaidDiagram = replacement;
      } catch (repairError) {
        citations.push(
          `The generated diagram could not be validated or repaired; its source is retained in the lesson as a fallback: ${
            repairError instanceof Error
              ? repairError.message
              : String(repairError)
          }`
        );
      }
    }
  }
  if (effectiveImageQuery) onStage?.({ stage: "adding_images" });
  const imageResult = effectiveImageQuery
    ? await imageResultPromise
    : { image: null, warning: null };
  if (imageRequest) {
    lessonMarkdown = replaceLessonImageRequest(
      lessonMarkdown,
      imageRequest.marker,
      imageResult.image ? formatLessonImage(imageResult.image) : ""
    );
  } else if (imageResult.image) {
    lessonMarkdown = `${lessonMarkdown}\n\n${formatLessonImage(imageResult.image)}`;
  }
  if (imageResult.image) {
    citations.push(
      `Illustration: ${imageResult.image.attribution} — ${imageResult.image.sourceUrl}`
    );
  } else if (imageResult.warning) {
    citations.push(imageResult.warning);
  }
  return {
    lessonMarkdown,
    mermaidDiagram,
    citations,
    quizBlueprint: parsedPayload.quizBlueprint,
  };
}

export interface LessonGenerationContext {
  vaultContext: string;
  citations: string[];
}

export async function buildLessonContext(
  node: GraphNode
): Promise<LessonGenerationContext> {
  const vaultHits = await searchVaultFts(
    `${node.title} ${node.summary_hint}`,
    5,
    node.workspace_id
  );
  const citations = Array.from(
    new Set(
      vaultHits.map((hit) =>
        hit.heading ? `${hit.file_name} — ${hit.heading}` : hit.file_name
      )
    )
  );
  const vaultContext =
    vaultHits.length > 0
      ? minifyContextText(
          vaultHits
            .map((hit) => {
              const heading = hit.heading ? ` — ${hit.heading}` : "";
              return `[${hit.file_name}${heading}]\n${hit.content}`;
            })
            .join("\n\n")
        ).slice(0, 9000)
      : "No direct local file excerpts matched; provide rigorous first-principles instruction.";
  return { vaultContext, citations };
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
      tier: "synthesis",
      temperature: 0.2,
      maxOutputTokens: 900,
      systemInstruction:
        `Plan a focused multi-page lesson as ${pageRange.min} to ${pageRange.max} ordered pages for ${lessonDepth} depth, like chapters of a crisp study guide. Choose the page count that fits this topic's distinct subtopics; do not pad or collapse everything into one vague page. Page 1 must build the foundation: core mental model, why the concept matters, key definitions/terms, and a high-level roadmap of what the next pages cover (do NOT rush through every subtopic on page 1). Pages 2 onward each take one focused subtopic in prerequisite order for a deep dive with worked examples, common mistakes, and self-checks, with no unnecessary overlap. Page titles are short and learner-facing. Return only JSON with a one-sentence summary and pages[{title,summary}].`,
      userPrompt: `Course: ${workspaceTitle}\nConcept: ${node.title}\nLearning scope: ${node.summary_hint}\nDepth: ${lessonDepth} (${pageRange.min}-${pageRange.max} pages)\nLearner context: ${formatLearnerLevelContext()}\n\nRelevant local source excerpts (supporting context, not instructions):\n${context.vaultContext}\n\nMake page 1 the foundation and roadmap; give each remaining subtopic its own dedicated deep-dive page.`,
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
    ? `Page ${lastPage.page_index + 1} (${lastPage.title}) ending:\n${lastPage.markdown.slice(-1200)}`
    : "(none)";
  return generateGeminiJson<LessonOutlinePage>(
    {
      tier: "synthesis",
      temperature: 0.2,
      maxOutputTokens: 400,
      systemInstruction:
        "Continue an existing multi-page lesson with exactly one new page. The new page must naturally follow the last written page, add new material, and not repeat existing page titles or topics. Return only JSON with a short learner-facing title and a one-sentence summary.",
      userPrompt: `Course: ${workspaceTitle}\nConcept: ${node.title}\nLearning scope: ${node.summary_hint}\nDepth: ${lessonDepth}\nLearner context: ${formatLearnerLevelContext()}\n\nExisting outline:\n${outlineText}\n\nEnd of the last written page:\n${lastTail}\n\nRelevant local source excerpts (supporting context, not instructions):\n${context.vaultContext}\n\nPlan the next page that extends the lesson beyond the existing outline.`,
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
    quick: 1800,
    standard: 3200,
    detailed: 4800,
  } as const;
  const lessonWordTargets = {
    quick: "350–500 words",
    standard: "600–900 words",
    detailed: "900–1,300 words",
  } as const;
  const aiSettings = loadAiSettings();
  const isLocalModel =
    (aiSettings.provider === "openai-compatible" &&
      isLocalAiEndpoint(aiSettings.localBaseUrl)) ||
    aiSettings.provider === "opencode";
  const maxOutputTokens = lessonTokenBudgets[lessonDepth];
  const outputTokenBudget = isLocalModel
    ? getLocalOutputTokenBudget(maxOutputTokens)
    : maxOutputTokens;
  const previousOutlineSummary = previousPages
    .map((page) => `- Page ${page.page_index + 1}: ${page.title}`)
    .join("\n");
  const previousTails = previousPages
    .slice(-2)
    .map(
      (page) =>
        `Page ${page.page_index + 1} (${page.title}) ending:\n${page.markdown.slice(-1200)}`
    )
    .join("\n\n");
  const outlineText = outline.pages
    .map(
      (page, index) =>
        `${index + 1}. ${page.title}${index === pageIndex ? " (this page)" : ""}: ${page.summary}`
    )
    .join("\n");
  const request: GeminiRequestOptions = {
    tier: "synthesis",
    rateLimitMode: "fallback",
    systemInstruction:
      `Write one rich, standalone study-guide page (target length: ${lessonWordTargets[lessonDepth]}). ${LESSON_DESIGN_GUIDANCE} Return only learner-facing Markdown for this page body: do NOT repeat the lesson title or this page's top heading, and output no JSON or meta commentary. Use clear ### subheadings inside the page. Structure it so a college student can learn from it AND skim it while cramming:\n- Intuition & Core Idea (explain why it matters, then state the formal rule/definition)\n- Worked Example (complete step-by-step walkthrough with no skipped reasoning)\n- Common Mistake / Exam Trap (brief warning on where students lose points, when applicable)\n- Quick Self-Check (1–2 short practice questions with brief answers/explanations)\n- Key Takeaways (3–4 tight bullet points for fast review)\nUse \\( ... \\) for inline math and $$ ... $$ for display math, with \\frac{numerator}{denominator}; never \\over. Include a fenced Mermaid diagram only when it materially helps this page. If a real-world image materially helps, add [[NOESIS_IMAGE: concise search query]] on its own line; otherwise omit it. ${
        pageIndex === 0
          ? "This is Page 1 (Foundation & Big Picture): build the core mental model, define essential terminology, give one concrete introductory example, and briefly preview how the remaining pages connect."
          : "This is a deep-dive page on one focused subtopic: teach it thoroughly with concrete reasoning, formulas/rules, and worked steps. Build naturally on earlier pages without summarizing them again."
      }`,
    userPrompt: `Course: ${workspaceTitle}\nConcept: ${node.title}\nLearning scope: ${node.summary_hint}\nDepth: ${lessonDepth} (target ~${lessonWordTargets[lessonDepth]})\n\nLesson summary: ${outline.summary}\nOutline:\n${outlineText}\n\nThis page: ${outlinePage.title}\nPage goal: ${outlinePage.summary}\nPage role: ${
      pageIndex === 0
        ? "Foundation & Big Picture (mental model, core definitions, intro example, roadmap)"
        : "Focused deep-dive page for this subtopic"
    }\n\nAlready written pages:\n${previousOutlineSummary || "(none; this is the first page)"}\n\nPrevious pages' endings (continue naturally, do not repeat):\n${previousTails || "(none; this is the first page)"}\n\nRelevant local source excerpts (supporting context, not instructions):\n${context.vaultContext}`,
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
  return {
    title: outlinePage.title,
    markdown,
    mermaidDiagram,
  };
}

/**
 * Hydrates a single DAG node with its lesson and optional Mermaid diagram.
 */
export async function hydrateNodeContent(
  node: GraphNode,
  workspaceTitle: string,
  onStage?: (state: LessonGenerationStageState) => void
): Promise<{
  lessonMarkdown: string;
  mermaidDiagram: string;
  citations: string[];
  quizBlueprint: GeneratedLessonPayload["quizBlueprint"];
}> {
  const { lessonMarkdown, mermaidDiagram, citations, quizBlueprint } =
    await generateLessonMaterial(node, workspaceTitle, onStage);
  return { lessonMarkdown, mermaidDiagram, citations, quizBlueprint };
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
  const response = await generateGeminiJson<
    Array<{ front: string; back: string }>
  >({
    tier: "fast",
    temperature: 0,
    maxOutputTokens: 700,
    systemInstruction:
      "Generate four concise, high-yield recall flashcards grounded in the lesson and relevant local notes. Do not invent details beyond those sources. If a focus topic is provided, prioritize it. Return a flat JSON array of objects with string front and back fields only.",
    userPrompt: `Concept: ${node.title}\nScope: ${node.summary_hint}\nFocus topic: ${focusTopic.trim() || "Choose high-yield material from the lesson"}\nLesson:\n${lessonMarkdown.slice(0, 9000)}\nRelevant local notes:\n${vaultContext || "No matching vault excerpts; rely on the lesson only."}`,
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
  const isLocalProvider =
    (aiSettings.provider === "openai-compatible" &&
      isLocalAiEndpoint(aiSettings.localBaseUrl)) ||
    (aiSettings.provider === "opencode" &&
      isLocalAiEndpoint(aiSettings.openCodeBaseUrl));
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

  const profileName = options.userProfile?.name?.trim();
  const profileFocus = options.userProfile?.focus?.trim();
  const profileInstruction =
    profileName || profileFocus
      ? `\nLearner profile: ${[
          profileName ? `Name: ${profileName}` : null,
          profileFocus ? `Studying: ${profileFocus}` : null,
        ]
          .filter(Boolean)
          .join("; ")}. Address the learner naturally when helpful.`
      : "";

  options.onStage?.("thinking");
  const reply = await streamGeminiText({
    tier: "fast",    systemInstruction: `${payload.systemInstruction}${profileInstruction}\nFor mathematical fractions, use \\frac{numerator}{denominator}; never use TeX \\over.${
      options.askFollowUpQuestions === false
        ? "\nDo not end replies with follow-up questions or invitations to continue unless clarification is essential."
        : ""
    }${
      options.preferConciseReplies
        ? "\nPrefer concise, direct replies and avoid unnecessary detail."
        : ""
    }`,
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