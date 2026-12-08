import {
  generateGeminiJson,
  getLocalOutputTokenBudget,
  isRateLimitApiError,
  isLocalAiEndpoint,
  parseGeminiJson,
} from "./geminiClient.ts";
import { loadAiSettings } from "./keyStore.ts";
import { minifyContextText } from "./tokenOptimizer.ts";
import { normalizeQuizQuestions } from "./diagnosticQuiz.ts";
import { parseExcalidrawScene } from "../utils/excalidrawScene.ts";
import {
  parseQuizDiagramAnswer,
  validateQuizDiagramGraph,
} from "../utils/quizDiagramAnswer.ts";
import { getDrawioSemantics } from "../utils/drawioDiagram.ts";
import { parseLessonQuizBlueprint } from "./lessonResponse.ts";
import {
  hasMermaidTransition,
  validateMermaidDiagram,
} from "../utils/mermaid.ts";
import { formatLearnerLevelContext } from "./learnerProfile.ts";
import type {
  GraphNode,
  QuizGenerationConfig,
  QuizDifficulty,
  QuizDifficultyMode,
  QuizGradingResult,
  QuizQuestion,
  QuizQuestionType,
} from "../types/domain";

const QUIZ_PREFERENCES_KEY = "noesis.quiz-preferences.v1";

export const DEFAULT_QUIZ_CONFIG: QuizGenerationConfig = {
  formats: ["mcq", "matching", "open_ended"],
  count: 5,
  language: "auto",
  difficultyMode: "medium",
  formatMode: "recommended",
};

function getQuestionSchema(
  formats: Iterable<QuizQuestionType>
): Record<string, unknown> {
  const selectedFormats = [...new Set(formats)];
  const properties: Record<string, unknown> = {
    type: { type: "STRING", enum: selectedFormats },
    prompt: { type: "STRING" },
    explanation: { type: "STRING" },
  };
  if (selectedFormats.includes("mcq")) {
    properties.options = { type: "ARRAY", items: { type: "STRING" } };
    properties.answerIndex = { type: "INTEGER" };
  }
  if (selectedFormats.includes("true_false")) {
    properties.answerIndex = { type: "INTEGER" };
  }
  if (selectedFormats.includes("multi_select")) {
    properties.options = { type: "ARRAY", items: { type: "STRING" } };
    properties.answerIndices = { type: "ARRAY", items: { type: "INTEGER" } };
  }
  if (selectedFormats.includes("fill_blank")) {
    properties.rubric = { type: "STRING" };
    properties.referenceAnswer = { type: "STRING" };
  }
  if (selectedFormats.includes("matching")) {
    properties.matchingPairs = {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          prompt: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["prompt", "answer"],
      },
    };
  }
  if (selectedFormats.includes("ordering")) {
    properties.orderItems = { type: "ARRAY", items: { type: "STRING" } };
    properties.correctOrder = { type: "ARRAY", items: { type: "INTEGER" } };
  }
  if (selectedFormats.includes("open_ended")) {
    properties.rubric = { type: "STRING" };
    properties.referenceAnswer = { type: "STRING" };
  }
  if (selectedFormats.includes("diagram")) {
    properties.rubric = { type: "STRING" };
    properties.referenceAnswer = { type: "STRING" };
  }
  if (selectedFormats.includes("coding")) {
    properties.rubric = { type: "STRING" };
    properties.referenceAnswer = { type: "STRING" };
    properties.language = { type: "STRING" };
    properties.starterCode = { type: "STRING" };
    properties.testCases = { type: "ARRAY", items: { type: "STRING" } };
    properties.hints = { type: "ARRAY", items: { type: "STRING" } };
  }
  properties.diagram = { type: "STRING" };

  const requiredByFormat: Partial<Record<QuizQuestionType, string[]>> = {
    mcq: ["options", "answerIndex"],
    true_false: ["answerIndex"],
    multi_select: ["options", "answerIndices"],
    fill_blank: ["rubric", "referenceAnswer"],
    matching: ["matchingPairs"],
    ordering: ["orderItems", "correctOrder"],
    open_ended: ["rubric", "referenceAnswer"],
    diagram: ["rubric", "referenceAnswer"],
    coding: ["rubric", "referenceAnswer", "language", "starterCode", "testCases"],
  };
  const requiredQuestionFields =
    selectedFormats.length === 1
      ? requiredByFormat[selectedFormats[0]] ?? []
      : [];

  return {
    type: "OBJECT",
    properties: {
      questions: {
        type: "ARRAY",
        items: {
          type: "OBJECT",
          properties,
          required: [
            "type",
            "prompt",
            "explanation",
            ...requiredQuestionFields,
          ],
        },
      },
    },
    required: ["questions"],
  };
}

export function loadQuizPreferences(): QuizGenerationConfig {
  try {
    const raw = localStorage.getItem(QUIZ_PREFERENCES_KEY);
    if (!raw) return DEFAULT_QUIZ_CONFIG;
    const value = JSON.parse(raw) as Partial<QuizGenerationConfig>;
    const formats = Array.isArray(value.formats)
      ? value.formats.filter(
          (format): format is QuizQuestionType =>
            format === "mcq" ||
            format === "true_false" ||
            format === "multi_select" ||
            format === "fill_blank" ||
            format === "matching" ||
            format === "ordering" ||
            format === "open_ended" ||
            format === "diagram" ||
            format === "coding"
        )
      : [];
    const count =
      value.count === 3 || value.count === 5 || value.count === 8 ||
      value.count === 10 || value.count === 12
        ? value.count
        : DEFAULT_QUIZ_CONFIG.count;
    const languages = [
      "auto",
      "C",
      "C++",
      "C#",
      "Python",
      "Java",
      "JavaScript",
      "TypeScript",
      "Rust",
      "SQL",
      "Go",
    ];
    const language =
      typeof value.language === "string" &&
      languages.includes(value.language)
        ? value.language
        : "auto";
    const savedFormats =
      formats.length === 1 && formats[0] === "mcq"
        ? DEFAULT_QUIZ_CONFIG.formats
        : formats;
    return {
      formats:
        savedFormats.length > 0
          ? [...new Set(savedFormats)]
          : DEFAULT_QUIZ_CONFIG.formats,
      count,
      language: language as QuizGenerationConfig["language"],
      difficultyMode: isDifficultyMode(value.difficultyMode)
        ? value.difficultyMode
        : DEFAULT_QUIZ_CONFIG.difficultyMode,
      formatMode:
        value.formatMode === "custom" ||
        (!value.formatMode &&
          savedFormats.length > 0 &&
          (savedFormats.length !== DEFAULT_QUIZ_CONFIG.formats.length ||
            DEFAULT_QUIZ_CONFIG.formats.some(
              (format) => !savedFormats.includes(format)
            )))
          ? "custom"
          : "recommended",
    };
  } catch {
    return DEFAULT_QUIZ_CONFIG;
  }
}

function isDifficultyMode(value: unknown): value is QuizDifficultyMode {
  return value === "easy" || value === "medium" || value === "hard" ||
    value === "progressive" || value === "balanced";
}

export function getDifficultyQuotas(
  count: QuizGenerationConfig["count"],
  mode: QuizDifficultyMode = "medium"
): Record<QuizDifficulty, number> {
  if (mode === "easy" || mode === "medium" || mode === "hard") {
    return {
      easy: mode === "easy" ? count : 0,
      medium: mode === "medium" ? count : 0,
      hard: mode === "hard" ? count : 0,
    };
  }
  const weights: Record<QuizDifficulty, number> =
    mode === "progressive"
      ? { easy: 0.3, medium: 0.4, hard: 0.3 }
      : { easy: 1 / 3, medium: 1 / 3, hard: 1 / 3 };
  const difficulties: QuizDifficulty[] = ["easy", "medium", "hard"];
  const quotas = Object.fromEntries(
    difficulties.map((difficulty) => [
      difficulty,
      Math.floor(count * weights[difficulty]),
    ])
  ) as Record<QuizDifficulty, number>;
  let remainder =
    count - difficulties.reduce((sum, difficulty) => sum + quotas[difficulty], 0);
  const byLargestRemainder = [...difficulties].sort(
    (left, right) =>
      count * weights[right] - Math.floor(count * weights[right]) -
      (count * weights[left] - Math.floor(count * weights[left]))
  );
  for (let index = 0; index < remainder; index += 1) {
    quotas[byLargestRemainder[index % byLargestRemainder.length]] += 1;
  }
  return quotas;
}

function assignDifficultyPlan(
  questions: QuizQuestion[],
  config: QuizGenerationConfig,
  generatedOffset = 0
): QuizQuestion[] {
  const plan = getDifficultySequence(config);
  return questions.map((question, index) => ({
    ...question,
    difficulty:
      index < generatedOffset
        ? question.difficulty ?? "medium"
        : plan[index - generatedOffset] ?? question.difficulty ?? "medium",
  }));
}

export function getDifficultySequence(
  config: QuizGenerationConfig
): QuizDifficulty[] {
  const quotas = getDifficultyQuotas(
    config.count,
    config.difficultyMode ?? "medium"
  );
  return (["easy", "medium", "hard"] as const).flatMap((difficulty) =>
    Array.from({ length: quotas[difficulty] }, () => difficulty)
  );
}

function describeDifficultySequence(
  config: QuizGenerationConfig,
  offset: number,
  count: number
): string {
  const sequence = getDifficultySequence(config).slice(offset, offset + count);
  if (sequence.length === 0) return "";
  return `Difficulty order: ${sequence.join(", ")}. Return questions in this exact order; difficulty is assigned by position. Make the actual challenge match: easy is direct recall or one step, medium applies a familiar concept, and hard requires multi-step reasoning or transfer. Avoid trick wording.`;
}

export function saveQuizPreferences(
  config: QuizGenerationConfig
): void {
  localStorage.setItem(QUIZ_PREFERENCES_KEY, JSON.stringify(config));
}

function extractCandidateQuestionObjects(rawText: string): unknown[] {
  const recovered: unknown[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objectStart = -1;

  for (let i = 0; i < rawText.length; i += 1) {
    const ch = rawText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === "{") {
      if (depth === 0) objectStart = i;
      depth += 1;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && objectStart >= 0) {
        const candidate = rawText.slice(objectStart, i + 1);
        objectStart = -1;
        if (
          candidate.includes('"prompt"') ||
          candidate.includes('"question"') ||
          candidate.includes('"options"')
        ) {
          try {
            const parsed = parseGeminiJson<Record<string, unknown>>(candidate);
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
              if (Array.isArray(parsed.questions)) {
                recovered.push(...parsed.questions);
              } else {
                recovered.push(parsed);
              }
            }
          } catch {
            // Skip unrecoverable fragment
          }
        }
      }
    }
  }
  return recovered;
}

export function parseQuizPayload(
  rawText: string,
  nodeId: string
): QuizQuestion[] {
  const stripped = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  try {
    const parsed = parseGeminiJson<unknown>(stripped || rawText);
    const normalized = normalizeQuizQuestions(
      Array.isArray(parsed) ? { questions: parsed } : parsed,
      nodeId
    );
    if (normalized.length > 0) return normalized;
  } catch {
    // Fall through to balanced-object recovery
  }

  const recovered = extractCandidateQuestionObjects(stripped || rawText);
  if (recovered.length > 0) {
    const normalized = normalizeQuizQuestions({ questions: recovered }, nodeId);
    if (normalized.length > 0) return normalized;
  }

  const parsed = parseGeminiJson<unknown>(rawText);
  return normalizeQuizQuestions(
    Array.isArray(parsed) ? { questions: parsed } : parsed,
    nodeId
  );
}

function getExpectedFormatCounts(
  config: QuizGenerationConfig
): Map<QuizQuestionType, number> {
  const counts = new Map<QuizQuestionType, number>();
  const formats = [...new Set(config.formats)];
  formats.forEach((format, index) => {
    const count =
      Math.floor(config.count / formats.length) +
      (index < config.count % formats.length ? 1 : 0);
    if (count > 0) counts.set(format, count);
  });
  return counts;
}

function formatCountsDescription(counts: Map<QuizQuestionType, number>): string {
  return [...counts]
    .filter(([, count]) => count > 0)
    .map(([format, count]) => `${count} ${format}`)
    .join(", ");
}

function getGenerationTokenBudget(
  counts: Map<QuizQuestionType, number>
): number {
  const tokensPerQuestion: Record<QuizQuestionType, number> = {
    mcq: 220,
    true_false: 150,
    multi_select: 240,
    fill_blank: 240,
    matching: 260,
    ordering: 240,
    open_ended: 300,
    diagram: 520,
    coding: 650,
  };
  let total = 200;
  for (const [format, count] of counts) {
    total += tokensPerQuestion[format] * count;
  }
  return total;
}

function selectQuestionsForCounts(
  questions: QuizQuestion[],
  counts: Map<QuizQuestionType, number>,
  language: QuizGenerationConfig["language"]
): QuizQuestion[] {
  const remaining = new Map(counts);
  const selected: QuizQuestion[] = [];
  for (const question of questions) {
    if (question.type === "coding") {
      if (
        language === "auto" &&
        !SUPPORTED_CODING_LANGUAGES.includes(question.language ?? "")
      ) {
        continue;
      }
      if (language !== "auto") question.language = language;
    }

    const slots = remaining.get(question.type) ?? 0;
    if (slots <= 0) continue;
    selected.push(question);
    remaining.set(question.type, slots - 1);
  }
  return selected;
}

function getMissingQuestionCounts(
  questions: QuizQuestion[],
  expected: Map<QuizQuestionType, number>
): Map<QuizQuestionType, number> {
  const actual = new Map<QuizQuestionType, number>();
  for (const question of questions) {
    actual.set(question.type, (actual.get(question.type) ?? 0) + 1);
  }
  return new Map(
    [...expected]
      .map(([format, count]) => [
        format,
        Math.max(0, count - (actual.get(format) ?? 0)),
      ] as const)
      .filter(([, count]) => count > 0)
  );
}

function appendWithUniqueIds(
  existing: readonly QuizQuestion[],
  additions: QuizQuestion[],
  attempt: number
): QuizQuestion[] {
  const usedIds = new Set(existing.map((question) => question.id));
  const usedPrompts = new Set(
    existing.map((question) =>
      question.prompt.trim().replace(/\s+/g, " ").toLowerCase()
    )
  );
  return additions.flatMap((question, index) => {
    const promptKey = question.prompt.trim().replace(/\s+/g, " ").toLowerCase();
    if (usedPrompts.has(promptKey)) return [];
    usedPrompts.add(promptKey);

    let id = question.id;
    if (usedIds.has(id)) {
      id = `${id}-supplement-${attempt}-${index + 1}`;
      let suffix = 1;
      while (usedIds.has(id)) {
        id = `${question.id}-supplement-${attempt}-${index + 1}-${suffix++}`;
      }
    }
    usedIds.add(id);
    return [id === question.id ? question : { ...question, id }];
  });
}

function describeMissingQuestions(
  missing: Map<QuizQuestionType, number>
): string {
  return [...missing]
    .map(([format, count]) => `${count} ${format}`)
    .join(", ");
}

const SUPPORTED_CODING_LANGUAGES = [
  "C",
  "C++",
  "C#",
  "Python",
  "Java",
  "JavaScript",
  "TypeScript",
  "Rust",
  "SQL",
  "Go",
];

export interface QuizBatchProgress {
  completed: number;
  total: number;
}

function normalizeValidQuizQuestions(
  value: unknown,
  nodeId: string,
  codingLanguage?: string
): QuizQuestion[] {
  return normalizeQuizQuestions(value, nodeId, {
    codingLanguage,
    strict: true,
  });
}

function getRateLimitMessage(
  error: unknown,
  operation: "generation" | "grading" = "generation"
): Error {
  const reason =
    error instanceof Error && error.message.trim()
      ? error.message
      : "Your AI provider is temporarily limiting requests.";
  const guidance =
    operation === "grading"
      ? "Please wait for the quota to reset, or use another available provider."
      : "Please try fewer questions, wait for the quota to reset, or use another available provider.";
  return new Error(
    `Quiz ${operation} couldn't finish because of a rate limit or quota. ${guidance} ${reason}`
  );
}

export function getLocalQuizBatches(
  expectedCounts: Map<QuizQuestionType, number>,
  outputTokenBudget: number
): Array<Map<QuizQuestionType, number>> {
  const batches: Array<Map<QuizQuestionType, number>> = [];
  const tokensPerQuestion: Record<QuizQuestionType, number> = {
    mcq: 220,
    true_false: 150,
    multi_select: 240,
    fill_blank: 240,
    matching: 260,
    ordering: 240,
    open_ended: 300,
    diagram: 520,
    coding: 650,
  };
  for (const [type, count] of expectedCounts) {
    const maxPerBatch =
      type === "mcq" || type === "true_false" ? 5 : 2;
    const batchSize = Math.max(
      1,
      Math.min(
        maxPerBatch,
        Math.floor((outputTokenBudget - 200) / tokensPerQuestion[type])
      )
    );
    for (let remaining = count; remaining > 0; remaining -= batchSize) {
      batches.push(new Map([[type, Math.min(batchSize, remaining)]]));
    }
  }
  return batches;
}

export async function generateNodeQuiz(
  node: GraphNode,
  config: QuizGenerationConfig,
  onProgress?: (progress: QuizBatchProgress) => void,
  signal?: AbortSignal,
  previousQuestions: readonly QuizQuestion[] = []
): Promise<QuizQuestion[]> {
  const generationConfig =
    config.formatMode === "recommended"
      ? {
          ...config,
          formats: parseLessonQuizBlueprint(node.quiz_blueprint_json)
            .recommendedFormats,
        }
      : config;
  if (generationConfig.formats.length === 0) {
    throw new Error("Select at least one question format.");
  }

  const lesson = minifyContextText(
    node.lesson_markdown ?? `${node.title}\n${node.summary_hint}`
  ).slice(0, 4000);
  const keyTakeaways =
    lesson.match(
      /(?:^|\n)#{1,3}\s*(?:key takeaways|takeaways)\s*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i
    )?.[1]?.trim() ?? node.summary_hint;
  const lessonDiagram =
    node.mermaid_diagram?.trim() ||
    node.lesson_markdown
      ?.match(/```mermaid[ \t]*\r?\n([\s\S]*?)\r?\n```/i)?.[1]
      ?.trim() ||
    "";
  const quizBlueprint = parseLessonQuizBlueprint(node.quiz_blueprint_json);
  const expectedCounts = getExpectedFormatCounts(generationConfig);
  const requestedLanguage =
    generationConfig.language === "auto"
      ? "Auto-detect from the lesson, then return the chosen language explicitly."
      : generationConfig.language;
  const difficultyGuidance = describeDifficultySequence(
    generationConfig,
    0,
    generationConfig.count
  );
  const prompt = `Lesson: ${node.title}\nLearner context: ${formatLearnerLevelContext()}\nRequired questions: ${formatCountsDescription(
    expectedCounts
  )} (total ${generationConfig.count})\nTarget language: ${requestedLanguage}\nKey takeaways: ${keyTakeaways.slice(
    0,
    500
  )}\n${difficultyGuidance}\nLesson quiz blueprint:\nRecommended formats: ${quizBlueprint.recommendedFormats.join(
    ", "
  )}\nDiagram guidance: ${
    quizBlueprint.diagramFocus || "Use diagrams only when they materially help."
  }\nLesson reference:\n${lesson}${
    lessonDiagram
      ? `\nSource lesson diagram (Mermaid):\n${lessonDiagram}\nUse this as an optional visual stimulus only for a suitable non-diagram question. If asking learners to explain or interpret it, use open_ended or another suitable format, never diagram.`
      : ""
  }${
    previousQuestions.length
      ? `\nQuestions already in this quiz (do not repeat or paraphrase):\n${previousQuestions
          .map(
            (question) =>
              `- ${question.type}: ${question.prompt.slice(0, 180)}`
          )
          .join("\n")}`
      : ""
  }`;
  const maxOutputTokens = getGenerationTokenBudget(expectedCounts);
  const questionSchema = getQuestionSchema(expectedCounts.keys());
  const systemInstruction =
    "Return one JSON object matching the schema, grounded in the lesson. Follow the requested format counts exactly. Include only fields relevant to each question type. MCQs need exactly four distinct options and an explicit correct answerIndex from 0 to 3. True/false questions use answerIndex 0 for True and 1 for False. Multi-select questions need exactly four distinct options and at least two valid answerIndices. Fill-in questions need concise reference answers and rubrics. Matching questions need at least three distinct prompt-answer pairs. Ordering questions need at least three orderItems shuffled from the intended sequence and correctOrder as their original zero-based indices in the intended sequence. Open-ended questions need concise reference answers and rubrics. Diagram questions must ask the learner to create, draw, construct, design, complete, modify, or convert a diagram as the answer; use Mermaid source or a visual graph with appropriate nodes and labeled directed connections, plus a rubric and concise reference description. Never use type diagram for a prompt that only asks learners to explain, describe, trace, or interpret a supplied diagram; those belong to open_ended or another suitable non-diagram format. A diagram field is a supplied visual stimulus, not the required response; include a starter diagram for a diagram question only when the prompt explicitly asks learners to complete or modify it. Do not require unsupported pixel-perfect freeform drawing. Other questions may include a valid Mermaid diagram only when a visual materially helps. Coding questions need a small starterCode, a supported language, and 1-3 testCases plus rubric and referenceAnswer. Never invent answer keys, filler options, missing fields, or unavailable lesson facts. Keep explanations, rubrics, and reference answers concise. Use no Markdown outside diagram source.";
  let questions: QuizQuestion[] = [];
  let lastError = "The generated quiz did not contain valid questions.";
  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw new DOMException("Quiz generation stopped.", "AbortError");
    }
  };

  const providerSettings = loadAiSettings();
  if (
    (providerSettings.provider === "openai-compatible" &&
      isLocalAiEndpoint(providerSettings.localBaseUrl)) ||
    providerSettings.provider === "opencode"
  ) {
    const batches = getLocalQuizBatches(
      expectedCounts,
      getLocalOutputTokenBudget(maxOutputTokens)
    );
    for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
      throwIfAborted();
      const batchCounts = batches[batchIndex];
      let batchQuestions: QuizQuestion[] = [];
      onProgress?.({ completed: batchIndex, total: batches.length });

      for (let attempt = 0; attempt < 2; attempt += 1) {
        throwIfAborted();
        const missing = getMissingQuestionCounts(batchQuestions, batchCounts);
        if (missing.size === 0) break;
        const existingQuestions = [
          ...previousQuestions,
          ...questions,
          ...batchQuestions,
        ]
          .map(
            (question) =>
              `- ${question.type}: ${question.prompt.slice(0, 180)}`
          )
          .join("\n");
        const missingCount = [...missing.values()].reduce(
          (total, count) => total + count,
          0
        );
        const batchPrompt = `${prompt}\n\nBatch ${batchIndex + 1} of ${batches.length}: generate exactly ${missingCount} question(s), only in these formats/counts: ${formatCountsDescription(missing)}.\n${describeDifficultySequence(generationConfig, questions.length + batchQuestions.length, missingCount)}\nPreviously generated prompts (do not repeat):\n${existingQuestions || "(none)"}${attempt > 0 ? `\nThe prior batch response was incomplete: ${lastError}. Return only the missing questions.` : ""}`;

        try {
          const raw = await generateGeminiJson<unknown>({
            tier: "fast",
            temperature: attempt === 0 ? 0.2 : 0,
            maxOutputTokens: getGenerationTokenBudget(missing),
            systemInstruction,
            userPrompt: batchPrompt,
            jsonSchema: getQuestionSchema(missing.keys()),
            rateLimitMode: "fail-fast",
            signal,
          });
          const additions = selectQuestionsForCounts(
            normalizeValidQuizQuestions(
              raw,
              node.id,
              generationConfig.language === "auto"
                ? undefined
                : generationConfig.language
            ),
            missing,
            generationConfig.language
          );
          const uniqueAdditions = appendWithUniqueIds(
            [...previousQuestions, ...questions, ...batchQuestions],
            additions,
            batchIndex * 2 + attempt + 1
          );
          if (uniqueAdditions.length === 0) {
            throw new Error(
              `The model returned no valid questions for ${formatCountsDescription(missing)}.`
            );
          }
          batchQuestions = selectQuestionsForCounts(
            [...batchQuestions, ...uniqueAdditions],
            batchCounts,
            generationConfig.language
          );
        } catch (error) {
          if (signal?.aborted) throw error;
          if (isRateLimitApiError(error)) throw getRateLimitMessage(error);
          lastError = error instanceof Error ? error.message : String(error);
          if (attempt === 1) {
            throw new Error(
              `Local quiz batch ${batchIndex + 1} of ${batches.length} failed: ${lastError}`
            );
          }
        }
      }

      const missing = getMissingQuestionCounts(batchQuestions, batchCounts);
      if (missing.size > 0) {
        throw new Error(
          `Local quiz generation omitted ${describeMissingQuestions(missing)} after one retry.`
        );
      }
      questions = selectQuestionsForCounts(
        [...questions, ...batchQuestions],
        expectedCounts,
        generationConfig.language
      );
      onProgress?.({ completed: batchIndex + 1, total: batches.length });
    }
    return assignDifficultyPlan(
      appendWithUniqueIds(previousQuestions, questions, 1),
      generationConfig,
      previousQuestions.length
    );
  }

  for (let attempt = 0; attempt < 2 && questions.length === 0; attempt += 1) {
    throwIfAborted();
    try {
      const raw = await generateGeminiJson<unknown>({
        tier: "fast",
        temperature: attempt === 0 ? 0.2 : 0,
        maxOutputTokens,
        systemInstruction,
        userPrompt:
          attempt === 0
            ? prompt
            : `${prompt}\n\nThe previous response could not be used: ${lastError} Return one complete JSON object with exactly ${generationConfig.count} valid questions and the requested format counts.`,
        jsonSchema: questionSchema,
        rateLimitMode: "fail-fast",
        signal,
      });
      questions = selectQuestionsForCounts(
        appendWithUniqueIds(
          previousQuestions,
          normalizeValidQuizQuestions(
            raw,
            node.id,
            generationConfig.language === "auto"
              ? undefined
              : generationConfig.language
          ),
          attempt + 1
        ),
        expectedCounts,
        generationConfig.language
      );
      if (questions.length === 0) {
        throw new Error("The model returned no valid requested question formats.");
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      if (isRateLimitApiError(error)) throw getRateLimitMessage(error);
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt === 1) {
        throw new Error(
          `Quiz generation returned no valid questions after one retry: ${lastError}`
        );
      }
    }
  }

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    throwIfAborted();
    const missing = getMissingQuestionCounts(questions, expectedCounts);
    if (missing.size === 0) {
      onProgress?.({ completed: 1, total: 1 });
      return assignDifficultyPlan(
        appendWithUniqueIds(previousQuestions, questions, 1),
        generationConfig,
        previousQuestions.length
      );
    }

    const missingCount = [...missing.values()].reduce(
      (total, count) => total + count,
      0
    );
    const existingQuestions = [...previousQuestions, ...questions]
      .map((question) => `- ${question.type}: ${question.prompt.slice(0, 180)}`)
      .join("\n");
    const completionPrompt = `${prompt}\n\nValid questions already generated:\n${existingQuestions}\nMissing question counts: ${formatCountsDescription(missing)}.\n${describeDifficultySequence(generationConfig, questions.length, missingCount)}\n${
      attempt > 1 ? `Previous supplement issue: ${lastError}\n` : ""
    }Generate exactly ${missingCount} additional question(s), only in those missing formats. Do not repeat an existing question. Every coding question must include language, starterCode, testCases, rubric, and referenceAnswer. Return one JSON object with a questions array.`;

    try {
      const raw = await generateGeminiJson<unknown>({
        tier: "fast",
        temperature: 0,
        maxOutputTokens: getGenerationTokenBudget(missing),
        systemInstruction,
        userPrompt: completionPrompt,
        jsonSchema: getQuestionSchema(missing.keys()),
        rateLimitMode: "fail-fast",
        signal,
      });
      const additions = selectQuestionsForCounts(
        normalizeValidQuizQuestions(
          raw,
          node.id,
          generationConfig.language === "auto"
            ? undefined
            : generationConfig.language
        ),
        missing,
        generationConfig.language
      );
      const uniqueAdditions = appendWithUniqueIds(
        [...previousQuestions, ...questions],
        additions,
        attempt
      );
      if (uniqueAdditions.length === 0) {
        throw new Error(
          `The model did not provide the missing question formats: ${describeMissingQuestions(missing)}.`
        );
      }

      questions = selectQuestionsForCounts(
        [...questions, ...uniqueAdditions],
        expectedCounts,
        generationConfig.language
      );
      const remaining = getMissingQuestionCounts(questions, expectedCounts);
      if (remaining.size > 0) {
        lastError = `The model still omitted: ${describeMissingQuestions(remaining)}.`;
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      if (isRateLimitApiError(error)) throw getRateLimitMessage(error);
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  const missing = getMissingQuestionCounts(questions, expectedCounts);
  const aiSettings = loadAiSettings();
  const localModelHint =
    (aiSettings.provider === "openai-compatible" &&
      isLocalAiEndpoint(aiSettings.localBaseUrl)) ||
    aiSettings.provider === "opencode"
      ? " For a local model, increase the maximum response tokens in Settings or reduce the question count."
      : "";
  throw new Error(
    `Quiz generation produced ${questions.length} of ${generationConfig.count} valid questions. Missing: ${describeMissingQuestions(missing) || "unknown formats"}. ${lastError}${localModelHint}`
  );
}

export interface SubjectiveQuizItem {
  id: string;
  type: "fill_blank" | "open_ended" | "diagram" | "coding";
  prompt: string;
  answer: string;
  rubric: string;
  referenceAnswer: string;
  language?: string;
  testCases?: string[];
}

async function compactDiagramAnswer(
  answer: string
): Promise<{ answer: string; validationError?: string }> {
  const diagram = parseQuizDiagramAnswer(answer);
  if (diagram?.mode === "mermaid") {
    try {
      await validateMermaidDiagram(diagram.mermaidSource);
    } catch (error) {
      return {
        answer: diagram.mermaidSource,
        validationError:
          error instanceof Error ? error.message : String(error),
      };
    }
    if (!hasMermaidTransition(diagram.mermaidSource)) {
      return {
        answer: diagram.mermaidSource,
        validationError:
          "Add at least one transition or connection to the Mermaid diagram.",
      };
    }
    return {
      answer: JSON.stringify({
        format: "mermaid",
        source: diagram.mermaidSource,
      }),
    };
  }
  if (diagram?.mode === "canvas" || diagram?.mode === "drawio") {
    let graph = { nodes: diagram.nodes, edges: diagram.edges };
    if (diagram.mode === "drawio") {
      if (!diagram.drawioXml?.trim()) {
        return {
          answer: "",
          validationError: "The Draw.io diagram XML is missing.",
        };
      }
      try {
        graph = await getDrawioSemantics(diagram.drawioXml);
      } catch (error) {
        return {
          answer: "",
          validationError:
            error instanceof Error ? error.message : String(error),
        };
      }
    }

    const graphValidationError = validateQuizDiagramGraph(
      graph.nodes,
      graph.edges
    );
    if (graphValidationError) {
      return {
        answer: "",
        validationError: graphValidationError,
      };
    }
    return {
      answer: JSON.stringify({
        format: "visual-graph",
        nodes: graph.nodes.map(({ id, position, data }) => ({
          id,
          shape: data.shape,
          label: data.label,
          isStart: data.isStart,
          isAccepting: data.isAccepting,
          position,
        })),
        edges: graph.edges.map(({ id, source, target, label }) => ({
          id,
          source,
          target,
          label: label ?? "",
        })),
      }),
    };
  }

  const scene = parseExcalidrawScene(answer);
  if (!scene) {
    return {
      answer,
      validationError: "The diagram answer could not be interpreted.",
    };
  }
  const elements = scene.elements
    .filter((element) => element.isDeleted !== true)
    .map((record) => {
      const summary: Record<string, unknown> = {};
      const elementRecord: Record<string, unknown> = { ...record };
      for (const key of [
        "id",
        "type",
        "text",
        "originalText",
        "containerId",
        "x",
        "y",
        "width",
        "height",
        "points",
        "startBinding",
        "endBinding",
        "startArrowhead",
        "endArrowhead",
      ]) {
        if (elementRecord[key] !== undefined) {
          summary[key] = elementRecord[key];
        }
      }
      return summary;
    });
  if (elements.length === 0) {
    return {
      answer: "[]",
      validationError: "The diagram contains no elements.",
    };
  }
  return { answer: JSON.stringify({ format: "legacy-excalidraw", elements }) };
}

export async function gradeSubjectiveBatch(
  items: SubjectiveQuizItem[],
  previouslyGraded: readonly QuizGradingResult[] = [],
  onProgress?: (
    results: QuizGradingResult[]
  ) => void | Promise<void>
): Promise<QuizGradingResult[]> {
  if (items.length === 0) return [];

  const validationErrors = new Map<string, string>();
  const gradeableItems: SubjectiveQuizItem[] = [];
  for (const item of items) {
    if (item.type !== "diagram") {
      gradeableItems.push(item);
      continue;
    }
    const compacted = await compactDiagramAnswer(item.answer);
    if (compacted.validationError) {
      validationErrors.set(item.id, compacted.validationError);
    } else {
      gradeableItems.push({ ...item, answer: compacted.answer });
    }
  }

  if (gradeableItems.length === 0) {
    const results = items.map((item) => ({
      id: item.id,
      score: 0,
      passed: false,
      feedback: `Diagram not graded: ${validationErrors.get(item.id) ?? "invalid answer."}`,
      optimalSolution:
        item.referenceAnswer || "Submit a valid diagram that meets the rubric.",
    }));
    await onProgress?.(results);
    return results;
  }

  const gradeableById = new Map(
    gradeableItems.map((item) => [item.id, item] as const)
  );
  const gradedById = new Map<string, QuizGradingResult>();
  for (const result of previouslyGraded) {
    const sourceItem = gradeableById.get(result.id);
    if (
      !sourceItem ||
      typeof result.score !== "number" ||
      !Number.isFinite(result.score) ||
      result.score < 0 ||
      result.score > 1 ||
      typeof result.feedback !== "string" ||
      !result.feedback.trim()
    ) {
      continue;
    }
    gradedById.set(result.id, {
      id: result.id,
      score: result.score,
      passed: result.score >= 0.7,
      feedback: result.feedback,
      optimalSolution: sourceItem.referenceAnswer,
    });
  }
  const getCompletedResults = () =>
    items.flatMap((item) => {
      const validationError = validationErrors.get(item.id);
      if (validationError) {
        return [
          {
            id: item.id,
            score: 0,
            passed: false,
            feedback: `Diagram not graded: ${validationError}`,
            optimalSolution:
              item.referenceAnswer ||
              "Submit a valid diagram that meets the rubric.",
          },
        ];
      }
      const result = gradedById.get(item.id);
      return result ? [result] : [];
    });
  let pendingItems = gradeableItems.filter(
    (item) => !gradedById.has(item.id)
  );
  let lastError = "";
  for (let attempt = 0; attempt < 2 && pendingItems.length > 0; attempt += 1) {
    const requestedItems = pendingItems;
    try {
      const response = await generateGeminiJson<unknown>({
        tier: "fast",
        temperature: 0,
        maxOutputTokens: Math.min(3000, 240 * requestedItems.length),
        rateLimitMode: "fail-fast",
        systemInstruction:
          "Grade every submitted answer strictly against its rubric and reference answer. For diagrams, assess semantic structure: Mermaid syntax and transitions, or graph node shapes, labels, start/accepting states, edge direction, and transition labels. Never infer missing connections. Do not execute code or reward visual polish. Return exactly one result per input id, with score from 0 to 1 and concise, specific feedback of at most 30 words. Do not return passed or a reference solution; those are derived from the quiz. Return a root JSON object.",
        userPrompt: `${
          attempt === 0
            ? "Grade these assessment answers."
            : "The previous response was incomplete or invalid. Grade only these remaining answers and include each listed id exactly once."
        }\n${minifyContextText(JSON.stringify(requestedItems))}`,
        jsonSchema: {
          type: "OBJECT",
          properties: {
            results: {
              type: "ARRAY",
              items: {
                type: "OBJECT",
                properties: {
                  id: { type: "STRING" },
                  score: { type: "NUMBER" },
                  feedback: { type: "STRING" },
                },
                required: ["id", "score", "feedback"],
              },
            },
          },
          required: ["results"],
        },
      });

      if (!response || typeof response !== "object" || !("results" in response)) {
        throw new Error("Grading response did not contain a results array.");
      }
      const results = (response as { results?: unknown }).results;
      if (!Array.isArray(results)) {
        throw new Error("Grading response did not contain a results array.");
      }

      const requestedIds = new Set(requestedItems.map((item) => item.id));
      for (const result of results) {
        if (!result || typeof result !== "object" || Array.isArray(result)) {
          continue;
        }
        const candidate = result as Record<string, unknown>;
        if (
          typeof candidate.id !== "string" ||
          !requestedIds.has(candidate.id) ||
          gradedById.has(candidate.id) ||
          typeof candidate.score !== "number" ||
          !Number.isFinite(candidate.score) ||
          candidate.score < 0 ||
          candidate.score > 1 ||
          typeof candidate.feedback !== "string" ||
          !candidate.feedback.trim()
        ) {
          continue;
        }
        const sourceItem = gradeableById.get(candidate.id);
        if (!sourceItem) continue;
        gradedById.set(candidate.id, {
          id: candidate.id,
          score: candidate.score,
          passed: candidate.score >= 0.7,
          feedback: candidate.feedback,
          optimalSolution: sourceItem.referenceAnswer,
        });
      }

      pendingItems = requestedItems.filter((item) => !gradedById.has(item.id));
      if (pendingItems.length > 0) {
        lastError = `The response omitted or returned invalid grades for ${pendingItems.length} answer(s).`;
      }
    } catch (error) {
      if (isRateLimitApiError(error)) {
        throw getRateLimitMessage(error, "grading");
      }
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt === 1) {
        throw new Error(`Quiz grading failed after one retry: ${lastError}`);
      }
    }
    await onProgress?.(getCompletedResults());
  }

  if (pendingItems.length > 0) {
    throw new Error(
      `Grading response was incomplete for ${pendingItems.length} answer(s) after one targeted retry. Please retry submission. ${lastError}`
    );
  }

  const completedResults = getCompletedResults();
  if (completedResults.length !== items.length) {
    const missing = items.filter(
      (item) => !completedResults.some((result) => result.id === item.id)
    );
    throw new Error(`Grading response omitted question ${missing[0]?.id}.`);
  }
  return completedResults;
}
