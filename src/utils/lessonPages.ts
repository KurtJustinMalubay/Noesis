import type {
  LessonOutline,
  LessonOutlinePage,
  LessonPage,
} from "../types/domain";
import { splitMarkdownIntoHeadingSections } from "./markdownSections.ts";

export function parseLessonOutline(
  value: string | null | undefined
): LessonOutline | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.pages)) return null;
    const pages = record.pages.flatMap((entry) => {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
      const page = entry as Record<string, unknown>;
      const title = typeof page.title === "string" ? page.title.trim() : "";
      if (!title) return [];
      return [
        {
          title,
          summary: typeof page.summary === "string" ? page.summary : "",
        },
      ];
    });
    if (pages.length === 0) return null;
    return {
      summary: typeof record.summary === "string" ? record.summary : "",
      pages,
    };
  } catch {
    return null;
  }
}

/** Keeps the active lesson page within the written pages. */
export function clampLessonPageIndex(index: number, pageCount: number): number {
  if (!Number.isFinite(index)) return 0;
  return Math.max(
    0,
    Math.min(Math.max(0, pageCount - 1), Math.trunc(index))
  );
}

export interface LessonPageProgress {
  total: number;
  completed: number;
  isComplete: boolean;
}

export function getLessonPageProgress(
  outline: LessonOutline | null,
  pageCount: number
): LessonPageProgress {
  const total = outline?.pages.length ?? pageCount;
  const completed = total > 0 ? Math.min(pageCount, total) : pageCount;
  return {
    total,
    completed,
    isComplete: total > 0 && pageCount >= total,
  };
}

export function trimLessonOutlineToPageCount(
  outline: LessonOutline,
  writtenPageCount: number
): LessonOutline | null {
  const count = Number.isFinite(writtenPageCount)
    ? Math.max(0, Math.min(outline.pages.length, Math.trunc(writtenPageCount)))
    : 0;
  if (count === outline.pages.length) return outline;
  if (count === 0) return null;
  return {
    ...outline,
    pages: outline.pages.slice(0, count),
  };
}

export function appendLessonOutlinePage(
  outline: LessonOutline,
  page: LessonOutlinePage
): LessonOutline {
  const baseTitle = page.title.trim().slice(0, 120) || `Page ${outline.pages.length + 1}`;
  const existingTitles = new Set(
    outline.pages.map((entry) => entry.title.trim().toLowerCase())
  );
  let title = baseTitle;
  let suffix = 2;
  while (existingTitles.has(title.toLowerCase())) {
    const suffixText = ` (${suffix})`;
    title = `${baseTitle.slice(0, Math.max(1, 120 - suffixText.length))}${suffixText}`;
    suffix += 1;
  }
  return {
    ...outline,
    pages: [
      ...outline.pages,
      {
        title,
        summary: page.summary.trim().slice(0, 400),
      },
    ],
  };
}

/**
 * Legacy or migrated lessons can contain more written pages than outline
 * entries. Grow the outline from those written pages so generating another
 * page continues after the last written page instead of overwriting one.
 */
export function ensureLessonOutlineCoversPages(
  outline: LessonOutline,
  pages: readonly Pick<LessonPage, "page_index" | "title">[]
): LessonOutline {
  if (pages.length === 0) return outline;
  const sortedPages = [...pages].sort(
    (left, right) => left.page_index - right.page_index
  );
  const nextIndex = Math.max(
    ...sortedPages.map((page) => page.page_index + 1)
  );
  if (outline.pages.length >= nextIndex) return outline;
  const outlinePages = [...outline.pages];
  for (const page of sortedPages) {
    while (outlinePages.length < page.page_index) {
      outlinePages.push({
        title: `Page ${outlinePages.length + 1}`,
        summary: "",
      });
    }
    if (page.page_index < outlinePages.length) continue;
    outlinePages.push({
      title: page.title.trim() || `Page ${page.page_index + 1}`,
      summary: "",
    });
  }
  while (outlinePages.length < nextIndex) {
    outlinePages.push({
      title: `Page ${outlinePages.length + 1}`,
      summary: "",
    });
  }
  return { ...outline, pages: outlinePages };
}

export type LessonDepth = "quick" | "standard" | "detailed";

const LESSON_OUTLINE_PAGE_RANGES: Record<
  LessonDepth,
  { min: number; max: number }
> = {
  quick: { min: 2, max: 3 },
  standard: { min: 3, max: 4 },
  detailed: { min: 4, max: 6 },
};

export function getLessonOutlinePageRange(lessonDepth: LessonDepth): {
  min: number;
  max: number;
} {
  return LESSON_OUTLINE_PAGE_RANGES[lessonDepth];
}

export interface PdfLessonPageDraft {
  title: string;
  markdown: string;
}

const PDF_PAGE_MARKER = /^\[Page\s+(\d+)\]$/i;

function normalizePdfPageMarkdown(lines: readonly string[]): string {
  return lines
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function derivePdfPageTitle(markdown: string, fallback: string): string {
  const firstLine = markdown
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s+/, "").trim())
    .find(Boolean);
  if (!firstLine) return fallback;
  const compact = firstLine.replace(/\s+/g, " ").trim();
  const sentence = compact.split(/(?<=[.!?])\s+/)[0]?.trim() || compact;
  const title =
    sentence.length > 120
      ? `${sentence.slice(0, 119).trimEnd()}…`
      : sentence;
  return title || fallback;
}

/**
 * Splits extracted PDF text (with `[Page N]` markers from the vault
 * extractor) into separate lesson pages. Text without markers still becomes
 * usable pages by falling back to heading sections.
 */
export function splitPdfTextIntoLessonPages(
  rawText: string,
  fallbackTitle = "Lesson"
): PdfLessonPageDraft[] {
  const text = rawText.trim();
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  const chunks: Array<{ pageNumber: number | null; lines: string[] }> = [];
  let current: { pageNumber: number | null; lines: string[] } = {
    pageNumber: null,
    lines: [],
  };
  let sawMarker = false;
  const pushCurrent = () => {
    if (current.lines.some((line) => line.trim())) {
      chunks.push(current);
    }
    current = { pageNumber: null, lines: [] };
  };
  for (const line of lines) {
    const marker = line.trim().match(PDF_PAGE_MARKER);
    if (marker) {
      sawMarker = true;
      pushCurrent();
      current = { pageNumber: Number(marker[1]), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  pushCurrent();

  if (!sawMarker) {
    const sections = splitMarkdownIntoHeadingSections(text);
    if (sections.length > 0) {
      return sections
        .map((section, index) => {
          const markdown = section.markdown.trim();
          const fallback =
            index === 0
              ? fallbackTitle.trim().slice(0, 120) || "Lesson"
              : `Page ${index + 1}`;
          return {
            title: section.label.trim().slice(0, 120) || fallback,
            markdown,
          };
        })
        .filter((draft) => draft.markdown.length > 0);
    }
  }

  return chunks
    .map((chunk, index) => {
      const markdown = normalizePdfPageMarkdown(chunk.lines);
      const pageNumber = chunk.pageNumber ?? index + 1;
      const fallback =
        index === 0 && chunks.length === 1
          ? fallbackTitle.trim().slice(0, 120) || `Page ${pageNumber}`
          : `Page ${pageNumber}`;
      return {
        title: derivePdfPageTitle(markdown, fallback),
        markdown,
      };
    })
    .filter((draft) => draft.markdown.length > 0);
}
