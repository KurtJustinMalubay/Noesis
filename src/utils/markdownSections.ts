export interface MarkdownSection {
  label: string;
  markdown: string;
}

/**
 * Splits Markdown at headings (levels 1-4). The heading line stays in the
 * section it opens. A single oversized heading-less body is grouped by
 * paragraphs so callers still get navigable sections.
 */
export function splitMarkdownIntoHeadingSections(
  markdown: string
): MarkdownSection[] {
  const trimmed = markdown.trim();
  if (!trimmed) return [];

  const lines = trimmed.split(/\r?\n/);
  const rawSections: MarkdownSection[] = [];
  let currentLabel = "Introduction";
  let currentLines: string[] = [];

  for (const line of lines) {
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      const sectionMd = currentLines.join("\n").trim();
      if (sectionMd) {
        rawSections.push({ label: currentLabel, markdown: sectionMd });
      }
      currentLabel = headingMatch[1].trim() || "Section";
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }

  const trailingMd = currentLines.join("\n").trim();
  if (trailingMd) {
    rawSections.push({ label: currentLabel, markdown: trailingMd });
  }

  // If there is only one large section without headings, split by paragraphs
  // so users can still skip forward and backward.
  if (rawSections.length === 1 && rawSections[0].markdown.length > 500) {
    const paragraphs = rawSections[0].markdown
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean);
    if (paragraphs.length > 1) {
      const grouped: string[] = [];
      let buffer = "";
      for (const paragraph of paragraphs) {
        if (buffer && buffer.length + paragraph.length > 480) {
          grouped.push(buffer);
          buffer = paragraph;
        } else {
          buffer = buffer ? `${buffer}\n\n${paragraph}` : paragraph;
        }
      }
      if (buffer) grouped.push(buffer);

      return grouped.map((text, index) => ({
        label: index === 0 ? "Introduction" : `Part ${index + 1}`,
        markdown: text,
      }));
    }
  }

  return rawSections;
}
