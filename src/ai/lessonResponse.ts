import { normalizeMermaidSource } from "../utils/mermaid.ts";
import type {
  LessonQuizBlueprint,
  QuizQuestionType,
} from "../types/domain";

const QUIZ_FORMATS: QuizQuestionType[] = [
  "mcq",
  "true_false",
  "multi_select",
  "fill_blank",
  "matching",
  "ordering",
  "open_ended",
  "diagram",
  "coding",
];
const DEFAULT_QUIZ_BLUEPRINT: LessonQuizBlueprint = {
  recommendedFormats: ["mcq", "matching", "open_ended"],
  diagramFocus: "",
};

export function extractLessonMermaid(
  markdown: string,
  providedDiagram = ""
): { lessonMarkdown: string; mermaidDiagram: string } {
  const normalizedMarkdown = markdown.replace(/\r\n?/g, "\n");
  const lines = normalizedMarkdown.split("\n");
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }

  let mermaidDiagram = normalizeMermaidSource(providedDiagram);
  let removedDiagram = false;
  const removals: Array<{ start: number; end: number }> = [];

  for (let index = 0; index < lines.length; index += 1) {
    const opening = lines[index].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!opening) continue;

    const marker = opening[1];
    const closingPattern = new RegExp(
      `^ {0,3}${marker[0]}{${marker.length},}[ \\t]*$`
    );
    let closingIndex = index + 1;
    while (
      closingIndex < lines.length &&
      !closingPattern.test(lines[closingIndex])
    ) {
      closingIndex += 1;
    }
    if (closingIndex >= lines.length) break;

    const info = opening[2].trim();
    if (/^mermaid(?:\s|$)/i.test(info)) {
      const source = normalizeMermaidSource(
        lines.slice(index + 1, closingIndex).join("\n")
      );
      if (
        !removedDiagram &&
        source &&
        (!mermaidDiagram || source === mermaidDiagram)
      ) {
        if (!mermaidDiagram) mermaidDiagram = source;
        removals.push({
          start: lineStarts[index],
          end: lineStarts[closingIndex] + lines[closingIndex].length,
        });
        removedDiagram = true;
      }
    }

    index = closingIndex;
  }

  if (removals.length === 0) {
    return { lessonMarkdown: normalizedMarkdown.trim(), mermaidDiagram };
  }

  let lessonMarkdown = "";
  let lastIndex = 0;
  for (const removal of removals) {
    lessonMarkdown += normalizedMarkdown.slice(lastIndex, removal.start);
    lastIndex = removal.end;
  }
  lessonMarkdown += normalizedMarkdown.slice(lastIndex);
  return {
    lessonMarkdown: lessonMarkdown.replace(/\n{3,}/g, "\n\n").trim(),
    mermaidDiagram,
  };
}

export function stripLeadingLessonTitle(markdown: string): string {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const titleIndex = lines.findIndex((line) => line.trim().length > 0);
  if (titleIndex < 0 || !/^#(?!#)\s+\S/.test(lines[titleIndex])) {
    return markdown;
  }
  lines.splice(titleIndex, 1);
  while (lines[titleIndex]?.trim() === "") {
    lines.splice(titleIndex, 1);
  }
  return lines.join("\n").trimStart();
}

export function normalizeLessonQuizBlueprint(
  value: unknown,
  strict = false
): LessonQuizBlueprint {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    if (strict) throw new Error("Lesson response is missing quizBlueprint.");
    return DEFAULT_QUIZ_BLUEPRINT;
  }
  const record = value as Record<string, unknown>;
  if (
    strict &&
    (typeof record.diagramFocus !== "string" ||
      !Array.isArray(record.recommendedFormats))
  ) {
    throw new Error("Lesson quizBlueprint must include formats and diagramFocus.");
  }
  const rawFormats = Array.isArray(record.recommendedFormats)
    ? record.recommendedFormats
    : [];
  const formats = Array.isArray(record.recommendedFormats)
    ? [...new Set(
        record.recommendedFormats.filter(
          (format): format is QuizQuestionType =>
            typeof format === "string" &&
            QUIZ_FORMATS.includes(format as QuizQuestionType)
        )
      )].slice(0, 4)
    : [];
  if (
    strict &&
    (rawFormats.length < 2 ||
      rawFormats.length > 4 ||
      formats.length !== rawFormats.length)
  ) {
    throw new Error(
      "Lesson quizBlueprint must recommend two to four supported formats."
    );
  }
  return {
    recommendedFormats:
      formats.length > 0
        ? formats
        : DEFAULT_QUIZ_BLUEPRINT.recommendedFormats,
    diagramFocus:
      typeof record.diagramFocus === "string"
        ? record.diagramFocus.trim().slice(0, 500)
        : "",
  };
}

export function parseLessonQuizBlueprint(
  value: string | null | undefined
): LessonQuizBlueprint {
  if (!value) return DEFAULT_QUIZ_BLUEPRINT;
  try {
    return normalizeLessonQuizBlueprint(JSON.parse(value));
  } catch {
    return DEFAULT_QUIZ_BLUEPRINT;
  }
}
