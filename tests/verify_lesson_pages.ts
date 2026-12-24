import assert from "node:assert/strict";
import { splitMarkdownIntoHeadingSections } from "../src/utils/markdownSections.ts";
import {
  appendLessonOutlinePage,
  clampLessonPageIndex,
  ensureLessonOutlineCoversPages,
  getLessonOutlinePageRange,
  getLessonPageProgress,
  parseLessonOutline,
  splitPdfTextIntoLessonPages,
  trimLessonOutlineToPageCount,
} from "../src/utils/lessonPages.ts";

const sections = splitMarkdownIntoHeadingSections(
  [
    "# Big topic",
    "",
    "Intro text.",
    "",
    "## First idea",
    "",
    "Body one.",
    "",
    "## Second idea",
    "",
    "Body two.",
  ].join("\n")
);
assert.equal(sections.length, 3);
assert.equal(sections[0].label, "Big topic");
assert.equal(sections[0].markdown.startsWith("# Big topic"), true);
assert.equal(sections[2].label, "Second idea");
assert.deepEqual(
  splitMarkdownIntoHeadingSections("   "),
  [],
  "blank markdown has no sections"
);

const paragraphFallback = splitMarkdownIntoHeadingSections(
  Array.from({ length: 6 }, (_, index) => `Paragraph ${index + 1}. ${"x".repeat(200)}`).join("\n\n")
);
assert.ok(
  paragraphFallback.length > 1,
  "one large heading-less body still splits into navigable parts"
);
assert.equal(paragraphFallback[0].label, "Introduction");
assert.equal(paragraphFallback[1].label, "Part 2");

const outline = parseLessonOutline(
  JSON.stringify({
    summary: "A quick tour",
    pages: [
      { title: "Start", summary: "First" },
      { title: "  Next  ", summary: 42 },
      { title: "" },
    ],
  })
);
assert.equal(outline?.pages.length, 2, "invalid outline pages are dropped");
assert.equal(outline?.pages[1].title, "Next");
assert.equal(outline?.pages[1].summary, "");
assert.equal(parseLessonOutline(null), null);
assert.equal(parseLessonOutline("{broken"), null);
assert.equal(parseLessonOutline(JSON.stringify({ pages: [] })), null);

assert.deepEqual(getLessonPageProgress(outline, 1), {
  total: 2,
  completed: 1,
  isComplete: false,
});
assert.equal(getLessonPageProgress(outline, 2).isComplete, true);
assert.equal(getLessonPageProgress(outline, 5).completed, 2);
assert.deepEqual(getLessonPageProgress(null, 3), {
  total: 3,
  completed: 3,
  isComplete: true,
});

assert.deepEqual(getLessonOutlinePageRange("quick"), { min: 2, max: 3 });
assert.deepEqual(getLessonOutlinePageRange("standard"), { min: 3, max: 4 });
assert.deepEqual(getLessonOutlinePageRange("detailed"), { min: 4, max: 6 });

assert.equal(clampLessonPageIndex(1, 3), 1);
assert.equal(clampLessonPageIndex(5, 3), 2, "next stops at the last page");
assert.equal(clampLessonPageIndex(-2, 3), 0, "previous stops at the first page");
assert.equal(clampLessonPageIndex(2, 0), 0, "no pages resolves to the first slot");
assert.equal(clampLessonPageIndex(Number.NaN, 3), 0);

const pdfPages = splitPdfTextIntoLessonPages(
  [
    "[Page 1]",
    "Introduction to the topic.",
    "",
    "[Page 2]",
    "Second page body.",
    "",
    "[Page 3]",
    "Third page body.",
  ].join("\n"),
  "Topic"
);
assert.equal(pdfPages.length, 3);
assert.equal(pdfPages[0].title, "Introduction to the topic.");
assert.equal(pdfPages[1].markdown, "Second page body.");
assert.equal(
  splitPdfTextIntoLessonPages("[Page 1]\n   \n[Page 2]\n\nOnly page.", "Topic").length,
  1,
  "blank PDF pages are skipped"
);
assert.equal(splitPdfTextIntoLessonPages("   ").length, 0);
const unmarkedPdfPages = splitPdfTextIntoLessonPages(
  "# Alpha\n\nBody A\n\n# Beta\n\nBody B",
  "Topic"
);
assert.equal(unmarkedPdfPages.length, 2);
assert.equal(unmarkedPdfPages[0].title, "Alpha");
assert.equal(unmarkedPdfPages[1].title, "Beta");

const plannedOutline = {
  summary: "Five planned pages",
  pages: [
    { title: "One", summary: "" },
    { title: "Two", summary: "" },
    { title: "Three", summary: "" },
    { title: "Four", summary: "" },
    { title: "Five", summary: "" },
  ],
};
const trimmedOutline = trimLessonOutlineToPageCount(plannedOutline, 2);
assert.deepEqual(
  trimmedOutline?.pages.map((page) => page.title),
  ["One", "Two"],
  "outline trims to written pages"
);
assert.equal(trimmedOutline?.summary, "Five planned pages");
assert.equal(
  trimLessonOutlineToPageCount(plannedOutline, 5),
  plannedOutline,
  "complete outline is returned unchanged"
);
assert.equal(
  trimLessonOutlineToPageCount(plannedOutline, 8),
  plannedOutline,
  "extra written pages do not extend the outline"
);
assert.equal(
  trimLessonOutlineToPageCount(plannedOutline, 0),
  null,
  "outline is cleared when no pages were written"
);

const legacyOutline = {
  summary: "Legacy outline",
  pages: [{ title: "One", summary: "First" }],
};
const legacyPages = [
  { page_index: 0, title: "One" },
  { page_index: 1, title: "Two" },
  { page_index: 2, title: "   " },
];
const coveredOutline = ensureLessonOutlineCoversPages(
  legacyOutline,
  legacyPages
);
assert.equal(coveredOutline.pages.length, 3);
assert.deepEqual(
  coveredOutline.pages.map((page) => page.title),
  ["One", "Two", "Page 3"]
);
assert.equal(coveredOutline.summary, "Legacy outline");
assert.equal(
  ensureLessonOutlineCoversPages(coveredOutline, legacyPages),
  coveredOutline,
  "outline already covering written pages is returned unchanged"
);
assert.equal(
  ensureLessonOutlineCoversPages(legacyOutline, []),
  legacyOutline,
  "no written pages leaves the outline unchanged"
);
const gappedOutline = ensureLessonOutlineCoversPages(legacyOutline, [
  { page_index: 3, title: "Fourth" },
]);
assert.deepEqual(
  gappedOutline.pages.map((page) => page.title),
  ["One", "Page 2", "Page 3", "Fourth"]
);

const extendedOutline = appendLessonOutlinePage(
  { summary: "Book", pages: [{ title: "Overview", summary: "All" }] },
  { title: "Overview", summary: "More detail" }
);
assert.equal(extendedOutline.pages.length, 2);
assert.equal(extendedOutline.pages[1].title, "Overview (2)");
assert.equal(
  appendLessonOutlinePage(
    { summary: "", pages: [{ title: "One", summary: "" }] },
    { title: "  ", summary: "New page" }
  ).pages[1].title,
  "Page 2"
);

console.log("Lesson page checks passed.");
