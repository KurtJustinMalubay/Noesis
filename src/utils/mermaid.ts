type Mermaid = typeof import("mermaid").default;

export interface MermaidEditorTextEdit {
  source: string;
  selectionStart: number;
  selectionEnd: number;
}

let mermaidQueue: Promise<void> = Promise.resolve();

export function applyMermaidEditorKey(
  source: string,
  selectionStart: number,
  selectionEnd: number,
  key: string,
  shiftKey = false
): MermaidEditorTextEdit | null {
  if (key === "Enter") {
    const lineStart = source.lastIndexOf("\n", selectionStart - 1) + 1;
    const indentation =
      source.slice(lineStart, selectionStart).match(/^[\t ]*/)?.[0] ?? "";
    const insertion = `\n${indentation}`;
    return {
      source:
        source.slice(0, selectionStart) +
        insertion +
        source.slice(selectionEnd),
      selectionStart: selectionStart + insertion.length,
      selectionEnd: selectionStart + insertion.length,
    };
  }
  if (key !== "Tab") return null;

  const lineStart = source.lastIndexOf("\n", selectionStart - 1) + 1;
  if (selectionStart === selectionEnd && !shiftKey) {
    const insertion = "  ";
    return {
      source:
        source.slice(0, selectionStart) +
        insertion +
        source.slice(selectionEnd),
      selectionStart: selectionStart + insertion.length,
      selectionEnd: selectionStart + insertion.length,
    };
  }

  const selectedEnd =
    selectionEnd > selectionStart && source[selectionEnd - 1] === "\n"
      ? selectionEnd - 1
      : selectionEnd;
  const nextLineBreak = source.indexOf("\n", selectedEnd);
  const blockEnd = nextLineBreak < 0 ? source.length : nextLineBreak;
  const lines = source.slice(lineStart, blockEnd).split("\n");

  if (shiftKey) {
    let removedFromFirstLine = 0;
    let removedTotal = 0;
    const outdentedLines = lines.map((line, index) => {
      const removed = line.startsWith("\t")
        ? 1
        : line.startsWith("  ")
          ? 2
          : line.startsWith(" ")
            ? 1
            : 0;
      if (index === 0) removedFromFirstLine = removed;
      removedTotal += removed;
      return line.slice(removed);
    });
    const nextSelectionStart = Math.max(
      lineStart,
      selectionStart - removedFromFirstLine
    );
    return {
      source:
        source.slice(0, lineStart) +
        outdentedLines.join("\n") +
        source.slice(blockEnd),
      selectionStart: nextSelectionStart,
      selectionEnd: Math.max(nextSelectionStart, selectionEnd - removedTotal),
    };
  }

  const indentedLines = lines.map((line) => `  ${line}`);
  return {
    source:
      source.slice(0, lineStart) +
      indentedLines.join("\n") +
      source.slice(blockEnd),
    selectionStart: selectionStart + 2,
    selectionEnd: selectionEnd + lines.length * 2,
  };
}

export function hasMermaidTransition(source: string): boolean {
  const uncommented = source
    .split(/\r?\n/)
    .map((line) => line.replace(/%%.*$/, ""))
    .join("\n");
  return /(?:-->|---|==>|-\.->|-->>|->>|--x|--o|-\)|-x|<\|--|\*--|o--|\|\|--)/.test(
    uncommented
  );
}

export function normalizeMermaidSource(source: string): string {
  const normalized = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim();
  const lines = normalized.split("\n");
  const opening = lines[0]?.match(/^[ \t]{0,3}(`{3,}|~{3,})(.*)$/);
  if (!opening) return normalized;

  const info = opening[2].trim();
  if (info && !/^mermaid(?:\s|$)/i.test(info)) return normalized;

  const marker = opening[1];
  const closingPattern = new RegExp(
    `^[ \\t]{0,3}${marker[0]}{${marker.length},}[ \\t]*$`
  );
  const closingIndex = lines.findIndex(
    (line, index) => index > 0 && closingPattern.test(line)
  );
  if (closingIndex !== lines.length - 1) return normalized;

  return lines.slice(1, closingIndex).join("\n").trim();
}

export function queueMermaidTask<T>(
  operation: (mermaid: Mermaid) => Promise<T>
): Promise<T> {
  const result = mermaidQueue.then(async () => {
    const { default: mermaid } = await import("mermaid");
    return operation(mermaid);
  });
  mermaidQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

export function validateMermaidDiagram(code: string): Promise<void> {
  const source = normalizeMermaidSource(code);
  if (!source) {
    return Promise.reject(new Error("Mermaid diagram source is empty."));
  }
  return queueMermaidTask(async (mermaid) => {
    const parsed = await mermaid.parse(source, { suppressErrors: false });
    if (!parsed) throw new Error("Mermaid did not recognize the diagram.");
  });
}
