export interface NoteChunkInput {
  chunk_index: number;
  heading: string | null;
  content: string;
}

export interface NotePage {
  /** Page number from a `[Page N]` marker, or null for unmarked notes. */
  pageNumber: number | null;
  heading: string | null;
  text: string;
}

export interface ReconstructedNote {
  pages: NotePage[];
  pageCount: number;
  charCount: number;
}

const PAGE_MARKER = /^\[Page\s+(\d+)\]$/i;

/**
 * Rebuilds a readable note from ordered vault chunks.
 *
 * PDF imports keep `[Page N]` markers as chunk headings, and a long page can
 * span several chunks, so chunks sharing a marker are merged back into one
 * page. Markdown/TXT imports have ordinary section headings and become one
 * continuous note instead.
 */
export function reconstructNotePages(
  chunks: readonly NoteChunkInput[]
): ReconstructedNote {
  const sorted = [...chunks].sort(
    (left, right) => left.chunk_index - right.chunk_index
  );
  const pages: NotePage[] = [];
  let current: NotePage | null = null;
  let sawPageMarker = false;

  for (const chunk of sorted) {
    const content = chunk.content.trim();
    if (!content) continue;
    const marker = chunk.heading?.trim().match(PAGE_MARKER);
    if (marker) {
      sawPageMarker = true;
      const pageNumber = Number(marker[1]);
      if (current && current.pageNumber === pageNumber) {
        current.text += `\n\n${content}`;
      } else {
        current = {
          pageNumber,
          heading: null,
          text: content,
        };
        pages.push(current);
      }
      continue;
    }
    if (!current) {
      current = {
        pageNumber: null,
        heading: chunk.heading,
        text: content,
      };
      pages.push(current);
      continue;
    }
    const sectionHeading = chunk.heading?.trim();
    current.text += `\n\n${sectionHeading ? `### ${sectionHeading}\n\n` : ""}${content}`;
  }

  const pageCount = sawPageMarker
    ? Math.max(0, ...pages.map((page) => page.pageNumber ?? 0))
    : pages.length;
  return {
    pages,
    pageCount,
    charCount: pages.reduce((total, page) => total + page.text.length, 0),
  };
}

export interface NoteMatch {
  pageIndex: number;
  start: number;
  end: number;
}

const MAX_NOTE_MATCHES = 500;

export function findNoteMatches(
  pages: readonly NotePage[],
  rawQuery: string
): NoteMatch[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [];
  const matches: NoteMatch[] = [];
  pages.forEach((page, pageIndex) => {
    const haystack = page.text.toLowerCase();
    let from = 0;
    while (matches.length < MAX_NOTE_MATCHES) {
      const index = haystack.indexOf(query, from);
      if (index < 0) break;
      matches.push({ pageIndex, start: index, end: index + query.length });
      from = index + Math.max(1, query.length);
    }
  });
  return matches;
}

export interface HighlightSegment {
  text: string;
  match: boolean;
  active?: boolean;
}

export interface HighlightRange {
  start: number;
  end: number;
}

/**
 * Splits note text into plain and highlighted segments for an in-note search.
 * Pass the active match's range (from `findNoteMatches`) to mark exactly that
 * occurrence as the current match.
 */
export function splitHighlightedText(
  text: string,
  rawQuery: string,
  activeRange?: HighlightRange
): HighlightSegment[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return text ? [{ text, match: false }] : [];
  const segments: HighlightSegment[] = [];
  const haystack = text.toLowerCase();
  let from = 0;
  while (from < text.length) {
    const index = haystack.indexOf(query, from);
    if (index < 0) {
      segments.push({ text: text.slice(from), match: false });
      break;
    }
    if (index > from) {
      segments.push({ text: text.slice(from, index), match: false });
    }
    const end = index + query.length;
    const isActive =
      activeRange !== undefined &&
      activeRange.start === index &&
      activeRange.end === end;
    segments.push(
      isActive
        ? { text: text.slice(index, end), match: true, active: true }
        : { text: text.slice(index, end), match: true }
    );
    from = end;
  }
  return segments;
}
