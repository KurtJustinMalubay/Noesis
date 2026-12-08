import {
  normalizeMathMarkdown,
  stripMathMarkup,
} from "../src/components/ui/normalizeMathMarkdown.ts";
import {
  extractLessonMermaid,
  isUsableLessonMarkdown,
  stripLeadingLessonTitle,
} from "../src/ai/lessonResponse.ts";
import { normalizeMermaidSource } from "../src/utils/mermaid.ts";
import { normalizeEscapedMarkdownLineBreaks } from "../src/utils/normalizeEscapedMarkdownLineBreaks.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

const normalized = normalizeMathMarkdown(
  String.raw`Inline \( \\Sigma^* \), block \[ \\emptyset \], and $\\varepsilon$; price \$5.`
);

assert(
  normalized.includes(String.raw`$ \Sigma^* $`) &&
    normalized.includes(String.raw`$$ \emptyset $$`) &&
    normalized.includes(String.raw`$\varepsilon$`),
  "alternate delimiters and double-escaped LaTeX commands should normalize"
);
assert(
  normalized.includes(String.raw`\$5`),
  "escaped currency must stay literal"
);
const repairedCurrency = normalizeMathMarkdown(
  'Balance ${alice.balance}; price $5.00; equation $x^2$.'
);
assert(
  repairedCurrency.includes('\\${alice.balance}') &&
    repairedCurrency.includes('\\$5.00') &&
    repairedCurrency.includes('$x^2$'),
  "currency markers should not be parsed as math while ordinary inline math remains intact"
);
const repairedSpacing = normalizeMathMarkdown(
  '**Objects**are concrete*instances*of a class; shared`class`attribute; **attributes**(data) and methods.'
);
assert(
  repairedSpacing.includes('**Objects** are concrete *instances* of a class') &&
    repairedSpacing.includes('shared `class` attribute') &&
    repairedSpacing.includes('**attributes** (data) and methods'),
  "missing whitespace around adjacent inline formatting should be restored"
);
const repairedEmptyFence = normalizeMathMarkdown(
  "Before\n\n```python\n\n```\n\nAfter"
);
assert(
  !repairedEmptyFence.includes("```") &&
    repairedEmptyFence.includes("Before\n\nAfter"),
  "empty code fences should not render as blank code panels"
);
const repairedCodeParagraph = normalizeMathMarkdown(
  'alice = BankAccount("Alice", 100.0) bob = BankAccount("Bob", 50.0)'
);
assert(
  repairedCodeParagraph.includes(
    '```text\nalice = BankAccount("Alice", 100.0)\nbob = BankAccount("Bob", 50.0)\n```'
  ),
  "consecutive unfenced code statements should render as a readable code block"
);
const repairedFStringParagraph = normalizeMathMarkdown(
  `print(f"Alice's balance: \${alice.balance}") # → 125.00 print(f"Bob's balance: \${bob.balance}") # → 30.00`
);
assert(
  repairedFStringParagraph.includes(
    `\`\`\`text\nprint(f"Alice's balance: \${alice.balance}") # → 125.00\nprint(f"Bob's balance: \${bob.balance}") # → 30.00\n\`\`\``
  ),
  "unfenced formatted-string examples should become code, not malformed inline math"
);
const repairedMarkdownFence = normalizeMathMarkdown(
  [
    "```markdown",
    "**What happened?**",
    "",
    "* The **class** `BankAccount` defines shared structure.",
    "* The **methods** operate on each object.",
    "---",
    "```",
  ].join("\n")
);
assert(
  repairedMarkdownFence.startsWith(
    "**What happened?**\n\n* The **class** `BankAccount` defines shared structure."
  ) &&
    !repairedMarkdownFence.startsWith("```"),
  "fenced explanatory Markdown should render as lesson content rather than raw code"
);
const normalizedFractions = normalizeMathMarkdown(
  String.raw`$$\frac{1}{3} + \frac{1}{4} + {2 \over 5} \div {4 \over 5}$$ and $A \over B$`
);
assert(
  normalizedFractions.includes(String.raw`\frac{2}{5}`) &&
    normalizedFractions.includes(String.raw`\frac{4}{5}`) &&
    normalizedFractions.includes(String.raw`\frac{A}{B}`),
  "infix TeX fractions inside math delimiters should normalize to standard frac commands"
);
const normalizedInlineStyle = normalizeMathMarkdown(
  String.raw`Inline $\dfrac{C^*}{\epsilon}$ and \(\displaystyle\frac{C^*}{\epsilon}\); display $$\dfrac{1}{2}$$ and \[\displaystyle\frac{1}{2}\].`
);
assert(
  normalizedInlineStyle.includes(String.raw`$\frac{C^*}{\epsilon}$`) &&
    normalizedInlineStyle.includes(
      String.raw`$\textstyle\frac{C^*}{\epsilon}$`
    ) &&
    normalizedInlineStyle.includes(String.raw`$$\dfrac{1}{2}$$`) &&
    normalizedInlineStyle.includes(String.raw`$$\displaystyle\frac{1}{2}$$`),
  "inline math should not force display-style fractions, while display equations retain their chosen style"
);
assert(
  stripMathMarkup(String.raw`Language \(\Sigma^*\) with \$5 and \(\emptyset\)`) ===
    "Language Σ^* with $5 and ∅",
  "canvas hints should display common inline math without raw delimiters"
);

const codeMarkdown = [
  "Inline `\\\\Sigma`",
  "Inline fraction `\\(2 \\\\over 5\\)`",
  "```latex",
  "$\\\\emptyset$",
  "\\(2 \\\\over 5\\)",
  "```",
].join("\n");
assert(
  normalizeMathMarkdown(codeMarkdown) === codeMarkdown,
  "math normalization must leave inline and fenced code unchanged"
);
const normalizedMermaid = normalizeMermaidSource(
  "  ~~~~mermaid\nflowchart TD\r\n  A --> B\r\n~~~~~  "
);
assert(
  normalizedMermaid === "flowchart TD\n  A --> B",
  "Mermaid sources should normalize Windows line endings and unwrap valid fences"
);
const extractedMermaid = extractLessonMermaid(
  [
    "# Lesson",
    "",
    "A meaningful explanation introduces this process and its core stages for learners.",
    "",
    "~~~Mermaid",
    "flowchart TD",
    "  A[Start] --> B[Finish]",
    "~~~",
    "",
    "A second diagram remains part of the lesson content.",
    "",
    "```mermaid",
    "sequenceDiagram",
    "  Alice->>Bob: Hello",
    "```",
  ].join("\n")
);
assert(
  extractedMermaid.mermaidDiagram ===
    "flowchart TD\n  A[Start] --> B[Finish]" &&
    !extractedMermaid.lessonMarkdown.includes("~~~Mermaid") &&
    extractedMermaid.lessonMarkdown.includes("```mermaid\nsequenceDiagram"),
  "lesson extraction should separate one Mermaid chart without discarding additional diagrams"
);
const duplicateMermaid = extractLessonMermaid(
  "Lesson text.\n\n```mermaid\nflowchart TD\n  A --> B\n```",
  "```mermaid\nflowchart TD\n  A --> B\n```"
);
assert(
  duplicateMermaid.mermaidDiagram === "flowchart TD\n  A --> B" &&
    !duplicateMermaid.lessonMarkdown.includes("```mermaid"),
  "a structured Mermaid chart repeated in lesson Markdown should not be duplicated"
);
assert(
  stripLeadingLessonTitle(
    "# Constructors – Special Initialization Routines\n\n## Learning goals\n\nExplain the concept."
  ) === "## Learning goals\n\nExplain the concept." &&
    stripLeadingLessonTitle("## Learning goals\n\nExplain the concept.") ===
      "## Learning goals\n\nExplain the concept.",
  "lesson display should remove only a leading title already shown in the reader header"
);
const codeOnlyWords = Array.from(
  { length: 30 },
  (_value, index) => `variable${index} function`
).join(" ");
assert(
  isUsableLessonMarkdown(
    "# Reliable lessons\n\n## Explanation\n\nA complete lesson explains the central idea in clear language, defines important terms before using them, and gives a relevant example.\n\n## Self-check\n\nLearners can check their understanding with a short question and review the main takeaways afterward."
  ),
  "complete, clearly structured learner-facing explanations should pass the lesson quality check"
);
assert(
  !isUsableLessonMarkdown(`# Code only\n\n\`\`\`text\n${codeOnlyWords}\n\`\`\``),
  "code-only responses must not pass the minimum lesson quality check"
);
assert(
  !isUsableLessonMarkdown(
    "# Incomplete lesson\n\nA long paragraph that describes a concept but has no instructional section, useful list, worked example, self-check, or clear structure to guide the learner through it."
  ) &&
    !isUsableLessonMarkdown(
      "# Lesson\n\n## Response\n\nI cannot help with that request, but I can provide a different topic.\n\n## Next step\n\nThis response is intentionally long enough to show that refusals are not saved as lessons, even when they have several headings."
    ),
  "under-structured lessons and provider refusals should fail lesson quality validation"
);
const escapedLineBreakMarkdown = String.raw`# Logic & Proof Techniques:\n\n## 1. Why Logic Matters\nLogic is useful.\n\n\(\nu\)`;
const normalizedLineBreaks = normalizeMathMarkdown(escapedLineBreakMarkdown);
assert(
  normalizedLineBreaks.startsWith(
    String.raw`# Logic & Proof Techniques:

## 1. Why Logic Matters
Logic is useful.

`
  ) &&
    normalizedLineBreaks.endsWith("$\\nu$"),
  "escaped lesson line breaks should restore Markdown structure and preserve LaTeX commands"
);
const malformedMathDelimiters = normalizeMathMarkdown(
  String.raw`Room proportions: $\\Phi \approx 1.618$. Enclosure is \[E = \frac{A_{solid}}{A_{total}}$$ and then $E$ approaches $1$.`
);
assert(
  malformedMathDelimiters.includes(
    String.raw`$$E = \frac{A_{solid}}{A_{total}}$$`
  ) &&
    !malformedMathDelimiters.includes(String.raw`\[E =`) &&
    malformedMathDelimiters.includes(String.raw`$\Phi \approx 1.618$`),
  "mismatched display-math delimiters should normalize rather than leak raw TeX"
);
const alternateMalformedMathDelimiters = normalizeMathMarkdown(
  String.raw`The equation is $$E = \frac{A_{solid}}{A_{total}}\] in the lesson.`
);
assert(
  alternateMalformedMathDelimiters.includes(
    String.raw`$$E = \frac{A_{solid}}{A_{total}}$$`
  ) && !alternateMalformedMathDelimiters.includes(String.raw`\]`),
  "display math closed with an alternate delimiter should be repaired"
);
const escapedLineBreakCode =
  "Inline `" +
  String.raw`\n` +
  "`\n\n```text\n" +
  String.raw`\n` +
  "\n```";
assert(
  normalizeEscapedMarkdownLineBreaks(escapedLineBreakCode) ===
    escapedLineBreakCode,
  "escaped line breaks inside inline and fenced code should remain unchanged"
);

console.log("✓ Rich content math normalization tests passed!");
