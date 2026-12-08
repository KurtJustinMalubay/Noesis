import type {
  QuizAnswer,
  QuizQuestion,
  QuizQuestionType,
} from "../types/domain";
import { normalizeMathMarkdown } from "../components/ui/normalizeMathMarkdown.ts";

const QUESTION_TYPE_ALIASES: Record<string, QuizQuestionType> = {
  mcq: "mcq",
  multiple_choice: "mcq",
  "multiple-choice": "mcq",
  "multiple choice": "mcq",
  true_false: "true_false",
  "true-false": "true_false",
  "true/false": "true_false",
  multi_select: "multi_select",
  "multi-select": "multi_select",
  "multiple select": "multi_select",
  fill_blank: "fill_blank",
  "fill-in-the-blank": "fill_blank",
  "fill in the blank": "fill_blank",
  matching: "matching",
  ordering: "ordering",
  sequencing: "ordering",
  open_ended: "open_ended",
  "open-ended": "open_ended",
  "open ended": "open_ended",
  diagram: "diagram",
  coding: "coding",
  code: "coding",
  coding_challenge: "coding",
  "coding challenge": "coding",
};

const DIAGRAM_CONSTRUCTION_ACTION =
  /\b(?:draw|create|construct|design|build|make|sketch|complete|finish|extend|modify|edit|convert|transform|produce|generate|visuali[sz]e|model|label|mark|annotate|add|fill(?:\s+in)?)\b/i;

function getQuestionType(
  item: Record<string, unknown>
): QuizQuestionType | null {
  const rawType = item.type ?? item.format ?? item.questionType;
  if (typeof rawType === "string") {
    const normalized = QUESTION_TYPE_ALIASES[rawType.trim().toLowerCase()];
    if (normalized) return normalized;
  }
  if (
    Array.isArray(item.options) ||
    Array.isArray(item.choices) ||
    Array.isArray(item.answers)
  ) {
    return "mcq";
  }
  if (
    typeof item.language === "string" ||
    typeof item.starterCode === "string" ||
    typeof item.codeTemplate === "string" ||
    Array.isArray(item.testCases)
  ) {
    return "coding";
  }
  if (
    typeof item.rubric === "string" ||
    typeof item.referenceAnswer === "string" ||
    typeof item.expectedAnswer === "string"
  ) {
    return "open_ended";
  }
  return null;
}

function normalizeOptions(value: unknown, strict = false): string[] {
  let candidates: unknown[];
  if (Array.isArray(value)) {
    candidates = value;
  } else if (value && typeof value === "object") {
    candidates = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, option]) => option);
  } else {
    candidates = [];
  }

  const options = candidates.map((option) => {
    if (typeof option === "string") {
      const cleaned = normalizeMathMarkdown(option).trim();
      // Reject raw JSON-like object strings if malformed
      if (/^\{[\s\S]*"[\w]+"[\s\S]*\}$/.test(cleaned)) return "";
      return cleaned;
    }
    if (option && typeof option === "object" && !Array.isArray(option)) {
      const record = option as Record<string, unknown>;
      const text = record.text ?? record.label ?? record.value;
      return typeof text === "string" ? normalizeMathMarkdown(text).trim() : "";
    }
    return typeof option === "number" || typeof option === "boolean"
      ? String(option)
      : "";
  });
  if (strict) {
    const unique = new Set<string>();
    return options.filter((option) => {
      if (!option) return false;
      const key = option.toLowerCase();
      if (unique.has(key)) return false;
      unique.add(key);
      return true;
    }).slice(0, 4);
  }
  const normalized = options.filter(Boolean).slice(0, 4);
  while (normalized.length < 4) {
    normalized.push(`Option ${String.fromCharCode(65 + normalized.length)}`);
  }
  const unique = new Set<string>();
  return normalized.map((option, index) => {
    let candidate = option;
    let suffix = index + 1;
    while (unique.has(candidate.toLowerCase())) {
      candidate = `${option} (${suffix++})`;
    }
    unique.add(candidate.toLowerCase());
    return candidate;
  });
}

function normalizeIndexArray(value: unknown, length: number): number[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(
    value.filter(
      (index): index is number =>
        typeof index === "number" &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < length
    )
  )].sort((left, right) => left - right);
}

function normalizeIndexSequence(value: unknown, length: number): number[] {
  if (!Array.isArray(value) || value.length !== length) return [];
  const sequence = value.filter(
    (index): index is number =>
      typeof index === "number" &&
      Number.isInteger(index) &&
      index >= 0 &&
      index < length
  );
  return sequence.length === length && new Set(sequence).size === length
    ? sequence
    : [];
}

function normalizeAnswerIndex(
  item: Record<string, unknown>,
  options: string[]
): number | null {
  const rawIndex = item.answerIndex ?? item.correctIndex;
  if (
    typeof rawIndex === "number" &&
    Number.isInteger(rawIndex) &&
    rawIndex >= 0 &&
    rawIndex < options.length
  ) {
    return rawIndex;
  }

  const rawAnswer =
    item.correctAnswer ?? item.answer ?? item.answerKey ?? item.correct;
  if (typeof rawAnswer === "number" && Number.isInteger(rawAnswer)) {
    if (rawAnswer >= 0 && rawAnswer < options.length) return rawAnswer;
    if (rawAnswer >= 1 && rawAnswer <= options.length) return rawAnswer - 1;
  }
  if (typeof rawAnswer !== "string") return null;

  const answer = rawAnswer.trim();
  const letter = answer.match(/^(?:option\s*)?([a-d])(?:[\s).:]|$)/i);
  if (letter) return letter[1].toUpperCase().charCodeAt(0) - 65;
  const number = answer.match(/^(?:option\s*)?([1-4])(?:[\s).:]|$)/i);
  if (number) return Number(number[1]) - 1;

  const normalizedAnswer = answer.toLowerCase();
  const matchingOption = options.findIndex(
    (option) => option.trim().toLowerCase() === normalizedAnswer
  );
  return matchingOption >= 0 ? matchingOption : null;
}

function getString(
  item: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = item[key];
    if (typeof value === "string" && value.trim()) {
      return normalizeMathMarkdown(value).trim();
    }
  }
  return null;
}

function normalizeTestCases(value: unknown): string[] {
  const candidates = Array.isArray(value)
    ? value
    : value === null || value === undefined
      ? []
      : [value];
  return candidates
    .map((testCase) => {
      if (typeof testCase === "string") return testCase.trim();
      if (typeof testCase === "number" || typeof testCase === "boolean") {
        return String(testCase);
      }
      if (testCase && typeof testCase === "object") {
        return JSON.stringify(testCase);
      }
      return "";
    })
    .filter(Boolean);
}

function normalizeHints(value: unknown): string[] {
  const candidates = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\r?\n/)
      : [];
  return candidates
    .filter((hint): hint is string => typeof hint === "string")
    .map((hint) => hint.trim())
    .filter(Boolean);
}

export function normalizeQuizQuestions(
  value: unknown,
  nodeId: string,
  defaults: { codingLanguage?: string; strict?: boolean } = {}
): QuizQuestion[] {
  const strict = defaults.strict ?? false;
  const rawQuestions = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? (value as Record<string, unknown>).questions
      : null;
  if (!Array.isArray(rawQuestions)) {
    throw new Error("Quiz response must contain a root object with questions.");
  }

  const questions: QuizQuestion[] = [];
  const seenIds = new Set<string>();
  for (let index = 0; index < rawQuestions.length; index += 1) {
    const rawQuestion = rawQuestions[index];
    if (
      !rawQuestion ||
      typeof rawQuestion !== "object" ||
      Array.isArray(rawQuestion)
    ) {
      continue;
    }

    const item = rawQuestion as Record<string, unknown>;
    const rawPrompt = getString(item, "prompt", "question", "q", "stem");
    const rawType = item.type ?? item.format ?? item.questionType;
    const detectedType =
      getQuestionType(item) ?? (rawPrompt ? "open_ended" : null);
    const type =
      detectedType === "diagram" &&
      rawPrompt &&
      !DIAGRAM_CONSTRUCTION_ACTION.test(rawPrompt)
        ? "open_ended"
        : detectedType;
    if (strict && (typeof rawType !== "string" || !type || !rawPrompt)) {
      continue;
    }
    if (!type) continue;
    const prompt = rawPrompt ?? "Explain the key idea from this lesson.";
    const explanation = getString(item, "explanation", "rationale");

    const requestedId = getString(item, "id", "questionId");
    let id = requestedId ?? `${nodeId}-question-${index + 1}`;
    if (seenIds.has(id)) {
      id = `${nodeId}-question-${index + 1}`;
      let suffix = 1;
      while (seenIds.has(id)) {
        id = `${nodeId}-question-${index + 1}-${suffix++}`;
      }
    }
    seenIds.add(id);

    const normalized: QuizQuestion = {
      id,
      type,
      prompt,
      explanation:
        explanation ??
        "Review the lesson section related to this question.",
      sourceNodeId: nodeId,
    };
    const rawDifficulty = item.difficulty;
    normalized.difficulty =
      rawDifficulty === "easy" ||
      rawDifficulty === "medium" ||
      rawDifficulty === "hard"
        ? rawDifficulty
        : "medium";

    if (type === "mcq" || type === "true_false" || type === "multi_select") {
      if (type === "true_false") {
        const answer = item.answer ?? item.correctAnswer ?? item.correct;
        const answerIndex =
          typeof item.answerIndex === "number" ? item.answerIndex : null;
        const validAnswer =
          typeof answer === "boolean" ||
          answer === 0 ||
          answer === 1 ||
          (typeof answer === "string" &&
            /^(true|false|yes|no|1|0)$/i.test(answer.trim())) ||
          answer === undefined &&
            (answerIndex === 0 || answerIndex === 1);
        if (!validAnswer) continue;
        const isTrue =
          answer === true ||
          answer === 1 ||
          (answer === undefined && answerIndex === 0) ||
          (typeof answer === "string" &&
            /^(true|yes|1)$/i.test(answer.trim()));
        normalized.options = ["True", "False"];
        normalized.answerIndex = isTrue ? 0 : 1;
      } else {
        const options = normalizeOptions(
          item.options ?? item.choices ?? item.answers,
          strict
        );
        if (strict && options.length !== 4) continue;
        normalized.options = options;
        if (type === "multi_select") {
          const rawAnswers =
            item.answerIndices ?? item.correctIndices ?? item.correctAnswers;
          const indices = normalizeIndexArray(rawAnswers, options.length);
          if (indices.length < 2) continue;
          normalized.answerIndices = indices;
        } else {
          const answerIndex = normalizeAnswerIndex(item, options);
          if (answerIndex === null && strict) continue;
          normalized.answerIndex = answerIndex ?? 0;
        }
      }
    } else if (type === "matching") {
      const rawPairs = item.matchingPairs ?? item.pairs;
      const matchingPairs = Array.isArray(rawPairs)
        ? rawPairs.flatMap((pair) => {
            if (!pair || typeof pair !== "object" || Array.isArray(pair)) {
              return [];
            }
            const record = pair as Record<string, unknown>;
            const prompt = getString(record, "prompt", "left", "question");
            const answer = getString(record, "answer", "right", "match");
            return prompt && answer ? [{ prompt, answer }] : [];
          })
        : [];
      const matchingOptions = normalizeHints(
        item.matchingOptions ?? item.options
      );
      const answers = matchingOptions.length
        ? matchingOptions
        : [...new Set(matchingPairs.map((pair) => pair.answer))].reverse();
      const answerIndices = matchingPairs.map((pair) =>
        answers.findIndex(
          (answer) => answer.trim().toLowerCase() === pair.answer.toLowerCase()
        )
      );
      const invalidMatching = strict
        ? matchingPairs.length < 3 ||
          new Set(matchingPairs.map((pair) => pair.prompt.toLowerCase())).size !==
            matchingPairs.length ||
          new Set(matchingPairs.map((pair) => pair.answer.toLowerCase())).size !==
            matchingPairs.length ||
          answers.length < 3 ||
          new Set(answers.map((answer) => answer.toLowerCase())).size !==
            answers.length ||
          answerIndices.some((index) => index < 0)
        : matchingPairs.length < 2 ||
          answers.length < 2 ||
          answerIndices.some((index) => index < 0);
      if (invalidMatching) {
        continue;
      }
      normalized.matchingPairs = matchingPairs;
      normalized.matchingOptions = answers;
      normalized.matchingAnswerIndices = answerIndices;
    } else if (type === "ordering") {
      const rawItems = item.orderItems ?? item.items;
      const orderItems = Array.isArray(rawItems)
        ? rawItems
            .filter((entry): entry is string => typeof entry === "string")
            .map((entry) => normalizeMathMarkdown(entry).trim())
            .filter(Boolean)
        : [];
      const correctOrder = normalizeIndexSequence(
        item.correctOrder ?? item.answerOrder,
        orderItems.length
      );
      if (
        orderItems.length < 3 ||
        (strict &&
          new Set(orderItems.map((entry) => entry.toLowerCase())).size !==
            orderItems.length) ||
        correctOrder.length !== orderItems.length
      ) {
        continue;
      }
      normalized.orderItems = orderItems;
      normalized.correctOrder = correctOrder;
    } else {
      const referenceAnswer = getString(
        item,
        "referenceAnswer",
        "sampleAnswer",
        "referenceSolution",
        "expectedAnswer",
        "modelAnswer",
        "solution",
        "answer",
        ...(strict ? [] : ["explanation"])
      );
      const rubric = getString(item, "rubric", "gradingCriteria");
      if (strict && !referenceAnswer) continue;
      normalized.referenceAnswer =
        referenceAnswer ?? `A correct response should address: ${prompt}`;
      const expectedKeyPoints = normalizeHints(item.expectedKeyPoints).join("; ");
      normalized.rubric =
        rubric ??
        (expectedKeyPoints ||
          "Assess accuracy, completeness, and whether the response addresses the prompt.");
      if (type === "coding") {
        const language =
          getString(item, "language", "programmingLanguage") ??
          defaults.codingLanguage ??
          (strict ? undefined : "auto");
        if (!language && strict) continue;
        normalized.language = language ?? "auto";
        normalized.starterCode =
          (getString(item, "starterCode", "codeTemplate", "template") ?? "")
            .replace(/\\r\\n/g, "\n")
            .replace(/\\n/g, "\n")
            .replace(/\\t/g, "\t");
        normalized.testCases = normalizeTestCases(
          item.testCases ?? item.sampleCases ?? item.examples
        );
        normalized.hints = normalizeHints(item.hints);
      }
    }
    const diagram = getString(item, "diagram", "visualDiagram");
    normalized.diagram = diagram
      ?.replace(/^```(?:mermaid)?\s*/i, "")
      .replace(/```$/g, "")
      .trim() || undefined;

    questions.push(normalized);
  }

  if (questions.length === 0) {
    throw new Error("Quiz response contained no valid questions. Please retry.");
  }
  return questions;
}

export function gradeObjectiveQuizAnswer(
  question: QuizQuestion,
  answer: QuizAnswer | undefined
): number | null {
  if (question.type === "mcq" || question.type === "true_false") {
    return typeof answer === "number"
      ? Number(answer === question.answerIndex)
      : null;
  }
  if (question.type === "multi_select") {
    if (!Array.isArray(answer) || !question.answerIndices?.length) return null;
    const correct = new Set(question.answerIndices);
    const selected = new Set(answer);
    const correctSelections = [...selected].filter((value) =>
      correct.has(value)
    ).length;
    const incorrectSelections = [...selected].filter(
      (value) => !correct.has(value)
    ).length;
    return Math.max(
      0,
      (correctSelections - incorrectSelections) / correct.size
    );
  }
  if (question.type === "matching") {
    if (
      !Array.isArray(answer) ||
      answer.length !== question.matchingAnswerIndices?.length
    ) {
      return null;
    }
    const correct = question.matchingAnswerIndices.filter(
      (expected, index) => answer[index] === expected
    ).length;
    return correct / question.matchingAnswerIndices.length;
  }
  if (question.type === "ordering") {
    if (!Array.isArray(answer) || answer.length !== question.correctOrder?.length) {
      return null;
    }
    const correct = question.correctOrder.filter(
      (expected, index) => answer[index] === expected
    ).length;
    return correct / question.correctOrder.length;
  }
  return null;
}
