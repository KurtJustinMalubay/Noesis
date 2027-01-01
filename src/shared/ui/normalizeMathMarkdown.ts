import { normalizeEscapedMarkdownLineBreaks } from "../../utils/normalizeEscapedMarkdownLineBreaks.ts";

const FENCED_CODE_PATTERN =
  /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n\2[ \t]*(?=\n|$)/g;
const INLINE_CODE_PATTERN = /(`+)(?!`)([^\r\n]*?)\1(?!`)/g;
const MATH_FOR_SPACING_PATTERN =
  /\\\[[\s\S]*?(?:\\\]|\$\$)|\$\$[\s\S]*?(?:\$\$|\\\])|\\\([\s\S]*?\\\)|(?<!\\)\$(?!\$)[^$\n]+(?<!\\)\$(?!\$)/g;

function normalizeLatexCommands(expression: string): string {
  return expression.replace(/\\\\(?=[A-Za-z])/g, "\\");
}

function normalizeInlineFractionStyle(expression: string): string {
  return expression
    .replace(/\\dfrac\b/g, "\\frac")
    .replace(/\\displaystyle\b/g, "\\textstyle");
}

function hasWrappingBraces(value: string): boolean {
  if (!value.startsWith("{") || !value.endsWith("}")) return false;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "{") depth += 1;
    if (value[index] === "}") depth -= 1;
    if (depth === 0 && index < value.length - 1) return false;
  }
  return depth === 0;
}

function normalizeOverFractions(expression: string): string {
  const leading = expression.match(/^\s*/)?.[0] ?? "";
  const trailing = expression.match(/\s*$/)?.[0] ?? "";
  const value = expression.trim();
  if (hasWrappingBraces(value)) {
    return `${leading}${normalizeOverFractions(value.slice(1, -1))}${trailing}`;
  }

  let result = "";
  let groupStart = -1;
  let depth = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] === "{") {
      if (depth === 0) groupStart = index;
      depth += 1;
    } else if (value[index] === "}") {
      depth -= 1;
      if (depth === 0 && groupStart >= 0) {
        result += `{${normalizeOverFractions(value.slice(groupStart + 1, index))}}`;
        groupStart = -1;
        continue;
      }
    }
    if (depth === 0) result += value[index];
  }

  depth = 0;
  for (let index = 0; index < result.length; index += 1) {
    if (result[index] === "{") depth += 1;
    else if (result[index] === "}") depth -= 1;
    else if (
      depth === 0 &&
      result.slice(index).match(/^\\over\b/)
    ) {
      const numerator = result.slice(0, index).trim();
      const denominator = result.slice(index + "\\over".length).trim();
      if (numerator && denominator) {
        return `${leading}\\frac{${unwrapGroup(numerator)}}{${unwrapGroup(
          denominator
        )}}${trailing}`;
      }
    }
  }
  return `${leading}${result}${trailing}`;
}

function unwrapGroup(value: string): string {
  return hasWrappingBraces(value.trim()) ? value.trim().slice(1, -1) : value.trim();
}

export function stripMathMarkup(value: string): string {
  const symbols: Record<string, string> = {
    Sigma: "Σ",
    sigma: "σ",
    varepsilon: "ε",
    epsilon: "ε",
    emptyset: "∅",
    subseteq: "⊆",
    ge: "≥",
    le: "≤",
    in: "∈",
    to: "→",
    rightarrow: "→",
    leftarrow: "←",
    times: "×",
    cdot: "·",
    alpha: "α",
    beta: "β",
    pi: "π",
    omega: "ω",
  };

  return value
    .replace(/\\\(([\s\S]*?)\\\)/g, "$1")
    .replace(/\\\[([\s\S]*?)\\\]/g, "$1")
    .replace(/\$\$([\s\S]*?)\$\$/g, "$1")
    .replace(/(?<!\\)\$([^$\n]+)\$(?!\$)/g, "$1")
    .replace(/\\\\(?=[A-Za-z])/g, "\\")
    .replace(
      /\\([A-Za-z]+)/g,
      (_command, name: string) => symbols[name] ?? name
    )
    .replace(/\\([{}_$])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function closeUnclosedCodeFences(markdown: string): string {
  const lines = markdown.split("\n");
  let openFence: string | null = null;
  for (const line of lines) {
    const match = line.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
    if (!match) continue;
    const fence = match[1];
    const rest = match[2].trim();
    if (!openFence) {
      openFence = fence;
    } else if (
      fence[0] === openFence[0] &&
      fence.length >= openFence.length &&
      rest.length === 0
    ) {
      openFence = null;
    }
  }
  if (!openFence) return markdown;
  return `${markdown.replace(/\n+$/, "")}\n${openFence}`;
}

function removeEmptyCodeFences(markdown: string): string {
  return markdown
    .replace(
      /(^|\n)[ \t]*(`{3,}|~{3,})[^\n]*\n(?:[ \t]*\n)*[ \t]*\2[ \t]*(?=\n|$)/g,
      (_match, prefix: string) => `${prefix}\n`
    )
    .replace(/\n{3,}/g, "\n\n");
}

function isMarkdownLikeBlock(content: string): boolean {
  const lines = content.trim().split("\n");
  const hasBlockMarkdown = lines.some((line) =>
    /^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s+|---+\s*$)/.test(line)
  );
  const hasInlineMarkdown =
    /(?:\*\*[^*\n]+\*\*|`[^`\n]+`|_[^_\n]+_)/.test(content);
  return hasBlockMarkdown && hasInlineMarkdown;
}

function unwrapMarkdownFences(markdown: string): string {
  return markdown.replace(
    /(^|\n)([ \t]*)(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)\n[ \t]*\3[ \t]*(?=\n|$)/g,
    (
      match,
      prefix: string,
      indent: string,
      _fence: string,
      info: string,
      body: string
    ) => {
      const language = info.trim().toLowerCase();
      if (
        (language === "" || language === "md" || language === "markdown") &&
        isMarkdownLikeBlock(body)
      ) {
        return `${prefix}${indent}${body}`;
      }
      return match;
    }
  );
}

function wrapUnfencedCodeParagraphs(markdown: string): string {
  return markdown
    .split(/(\n{2,})/)
    .map((paragraph) => {
      if (
        !paragraph.trim() ||
        /^\n+$/.test(paragraph) ||
        /NOESIS(?:BLOCK)?CODEREF\d+END|^#{1,6}\s|^\s*(?:[-*+]\s|\d+[.)]\s|>)/m.test(
          paragraph
        )
      ) {
        return paragraph;
      }

      const assignments =
        paragraph.match(
          /(?:^|\s)(?:(?:const|let|var)\s+)?[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\s*=/g
        ) ?? [];
      const calls =
        paragraph.match(
          /(?:^|\s)(?:print|console\.log|[A-Za-z_$][\w$]*\.[A-Za-z_$][\w$]*)\s*\(/g
        ) ?? [];
      if (
        assignments.length + calls.length < 2 ||
        !/(?:=|;|#|\b(?:print|console\.log)\s*\()/.test(paragraph)
      ) {
        return paragraph;
      }

      const code = paragraph
        .trim()
        .replace(
          /(?<!=)[ \t]+(?=(?:(?:const|let|var)\s+)?(?:print|console\.log|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*(?:=|\())/g,
          "\n"
        );
      return `\`\`\`text\n${code}\n\`\`\``;
    })
    .join("");
}

function fixBrokenInlineEmphasis(markdown: string): string {
  return markdown
    .split("\n")
    .map((line) => {
      // Repair padded single-asterisk italics like "add * x* to" -> "add *x* to"
      // without touching multiplication ("2 * 3 * 4") or bullet markers.
      let next = line.replace(
        /(?<=[(\s,;:])\*[ \t]+([^\s*][^*\n]{0,40}?)\*(?=[)\s.,;:!?]|$)/g,
        (match, inner: string) => (/[ \t]$/.test(inner) ? match : `*${inner}*`)
      );

      // Pair-aware ** scanner: only move whitespace inside an actual
      // opening->closing bold span (0->1, 2->3, ...). Never match across
      // closing->opening boundaries (which previously deleted spaces between
      // adjacent bold terms on the same line, e.g. "**queue** is ... **rear**").
      const markerPositions: number[] = [];
      for (let i = 0; i < next.length - 1; i += 1) {
        if (next[i] === "*" && next[i + 1] === "*" && next[i - 1] !== "\\") {
          markerPositions.push(i);
          i += 1;
        }
      }

      if (markerPositions.length >= 2) {
        let rebuilt = "";
        let cursor = 0;
        const pairCount = Math.floor(markerPositions.length / 2);
        for (let p = 0; p < pairCount; p += 1) {
          const openIdx = markerPositions[p * 2];
          const closeIdx = markerPositions[p * 2 + 1];
          const inner = next.slice(openIdx + 2, closeIdx);
          const leadingWs = inner.match(/^[ \t]+/)?.[0] ?? "";
          const trailingWs = inner.match(/[ \t]+$/)?.[0] ?? "";
          const trimmed = inner.trim();

          rebuilt += next.slice(cursor, openIdx);
          if (trimmed.length > 0 && (leadingWs || trailingWs)) {
            const prevChar = rebuilt.length > 0 ? rebuilt[rebuilt.length - 1] : "";
            const nextChar = next[closeIdx + 2] ?? "";
            const addBefore =
              leadingWs && prevChar !== "" && !/[ \t(]/.test(prevChar)
                ? " "
                : "";
            const addAfter =
              trailingWs && nextChar !== "" && !/[ \t).,;:!?]/.test(nextChar)
                ? " "
                : "";
            rebuilt += `${addBefore}**${trimmed}**${addAfter}`;
          } else {
            rebuilt += next.slice(openIdx, closeIdx + 2);
          }
          cursor = closeIdx + 2;
        }
        rebuilt += next.slice(cursor);
        next = rebuilt;
      }

      // Close an unclosed ** on a single line if an odd count remains.
      if (markerPositions.length % 2 === 1) {
        next = `${next}**`;
      }
      return next;
    })
    .join("\n");
}

function repairInlineMarkdownSpacing(markdown: string): string {
  const inlineMarkupPattern =
    /NOESISCODEREF\d+END|`+[^`\n]+`+|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|_[^_\n]+_/g;
  return markdown.replace(
    inlineMarkupPattern,
    (markup, offset: number, source: string) => {
      const previous = source[offset - 1] ?? "";
      const rest = source.slice(offset + markup.length);
      const next = rest[0] ?? "";
      const needsParentheticalSpace =
        next === "(" &&
        /^\([^()]{1,40}\)(?:\s+(?:and|or|that|which|is|are)\b|[.,;:!?]|$)/i.test(
          rest
        );
      const before = /[\p{L}\p{N}]/u.test(previous) ? " " : "";
      const after =
        /[\p{L}\p{N}]/u.test(next) || needsParentheticalSpace ? " " : "";
      return `${before}${markup}${after}`;
    }
  );
}

function normalizeCitationMarkers(markdown: string): string {
  return markdown
    .replace(/【(\d+)(?::\d+)?(?:†[^】]*)?】/g, "[$1]")
    .replace(/(\[\d+\])[ \t]+(?=\[\d+\])/g, "$1")
    .replace(/(\[\d+\])[ \t]+([.,;:!?])/g, "$1$2");
}

function escapeCurrencyMarkers(markdown: string): string {
  return markdown.replace(
    /(?<![\\$])\$(?!\$)(?=\{|\d{1,3}(?:,\d{3})*(?:\.\d{2})\b)/g,
    String.raw`\$`
  );
}

function closeUnclosedDisplayMath(markdown: string): string {
  const matches = markdown.match(/(?<!\\)\$\$/g);
  if (matches && matches.length % 2 === 1) {
    return `${markdown.replace(/\s+$/, "")}\n$$`;
  }
  return markdown;
}

function repairMismatchedDisplayMath(markdown: string): string {
  const delimiters = [...markdown.matchAll(/\\\[|\\\]/g)];
  const openDelimiters: number[] = [];
  const unmatchedClosers: number[] = [];

  for (const delimiter of delimiters) {
    if (delimiter.index === undefined) continue;
    if (delimiter[0] === "\\[") {
      openDelimiters.push(delimiter.index);
    } else if (openDelimiters.length > 0) {
      openDelimiters.pop();
    } else {
      unmatchedClosers.push(delimiter.index);
    }
  }

  const displayDollarCount = markdown.match(/(?<!\\)\$\$/g)?.length ?? 0;
  if (displayDollarCount % 2 === 0) return markdown;

  const unmatchedIndex =
    openDelimiters.pop() ?? unmatchedClosers.pop();
  if (unmatchedIndex === undefined) return markdown;

  return `${markdown.slice(0, unmatchedIndex)}$$${markdown.slice(
    unmatchedIndex + 2
  )}`;
}

export function normalizeMathMarkdown(markdown: string): string {
  const protectedCode: string[] = [];
  const protectCode = (code: string) => {
    const index = protectedCode.push(code) - 1;
    return `NOESISCODEREF${index}END`;
  };
  const protectBlockCode = (code: string) => {
    const index = protectedCode.push(code) - 1;
    return `NOESISBLOCKCODEREF${index}END`;
  };
  const protectFencedCode = (value: string) =>
    value.replace(
      FENCED_CODE_PATTERN,
      (match, prefix: string) =>
        `${prefix}${protectBlockCode(match.slice(prefix.length))}`
    );

  const preparedMarkdown = closeUnclosedCodeFences(
    unwrapMarkdownFences(
      removeEmptyCodeFences(normalizeEscapedMarkdownLineBreaks(markdown))
    )
  );
  let normalized = protectFencedCode(preparedMarkdown).replace(
    INLINE_CODE_PATTERN,
    protectCode
  );
  normalized = protectFencedCode(wrapUnfencedCodeParagraphs(normalized));
  normalized = escapeCurrencyMarkers(normalized);
  const spacingProtectedMath: string[] = [];
  normalized = normalized.replace(MATH_FOR_SPACING_PATTERN, (math) => {
    const index = spacingProtectedMath.push(math) - 1;
    return `NOESISMATHREF${index}END`;
  });
  normalized = repairInlineMarkdownSpacing(normalized).replace(
    /NOESISMATHREF(\d+)END/g,
    (_match, index: string) => spacingProtectedMath[Number(index)] ?? ""
  );

  normalized = repairMismatchedDisplayMath(normalized)
    .replace(
      /\\\[([\s\S]*?)\\\]/g,
      (_match, expression: string) =>
        `$$${normalizeLatexCommands(expression)}$$`
    )
    .replace(/\\\(([\s\S]*?)\\\)/g, (_match, expression: string) => {
      const collapsed = expression.replace(/\s*\n\s*/g, " ");
      return `$${normalizeInlineFractionStyle(
        normalizeLatexCommands(collapsed)
      )}$`;
    });

  normalized = closeUnclosedDisplayMath(normalized);

  normalized = normalized.replace(
    /(?<!\\)(\${1,2})([\s\S]*?)(?<!\\)\1/g,
    (_match, delimiter: string, expression: string) => {
      const normalizedExpression = normalizeLatexCommands(
        delimiter === "$" ? expression.replace(/\s*\n\s*/g, " ") : expression
      );
      const fractionStyleNormalized =
        delimiter === "$"
          ? normalizeInlineFractionStyle(normalizedExpression)
          : normalizedExpression;
      return `${delimiter}${normalizeOverFractions(
        fractionStyleNormalized
      )}${delimiter}`;
    }
  );

  // Protect math blocks before repairing inline markdown emphasis
  const protectedMath: string[] = [];
  normalized = normalized.replace(
    /(?<!\\)(\${1,2})([\s\S]*?)(?<!\\)\1/g,
    (block) => {
      const index = protectedMath.push(block) - 1;
      return `NOESISMATHREF${index}END`;
    }
  );

  normalized = normalizeCitationMarkers(fixBrokenInlineEmphasis(normalized));

  normalized = normalized.replace(
    /NOESISMATHREF(\d+)END/g,
    (_match, index: string) => protectedMath[Number(index)] ?? ""
  );

  return normalized.replace(
    /NOESIS(?:BLOCK)?CODEREF(\d+)END/g,
    (_match, index: string) => protectedCode[Number(index)] ?? ""
  );
}

export function sanitizeAiContent(markdown: string): string {
  return normalizeMathMarkdown(markdown);
}
