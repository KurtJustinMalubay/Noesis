import assert from "node:assert/strict";
import {
  findNoteMatches,
  reconstructNotePages,
  splitHighlightedText,
} from "../src/vault/noteReader.ts";

const pdfNote = reconstructNotePages([
  { chunk_index: 2, heading: "[Page 1]", content: "Second half of page one." },
  { chunk_index: 0, heading: "[Page 1]", content: "First half of page one." },
  { chunk_index: 3, heading: "[Page 2]", content: "Page two body." },
  { chunk_index: 4, heading: "Deep dive", content: "A section under page two." },
  { chunk_index: 5, heading: "[Page 4]", content: "Page four after an empty page." },
]);

assert.equal(pdfNote.pages.length, 3, "chunks should merge into pages");
assert.equal(
  pdfNote.pages[0].text,
  "First half of page one.\n\nSecond half of page one.",
  "same-page chunks are ordered by chunk index and merged"
);
assert.equal(
  pdfNote.pages[1].text,
  "Page two body.\n\n### Deep dive\n\nA section under page two.",
  "section headings inside a page stay readable"
);
assert.equal(pdfNote.pageCount, 4, "page count comes from the PDF markers");
assert.equal(pdfNote.pages[2].pageNumber, 4);

const markdownNote = reconstructNotePages([
  { chunk_index: 0, heading: "Intro", content: "Hello" },
  { chunk_index: 1, heading: "Details", content: "More text" },
]);
assert.equal(markdownNote.pages.length, 1, "unmarked notes stay continuous");
assert.equal(markdownNote.pageCount, 1);
assert.equal(markdownNote.pages[0].text, "Hello\n\n### Details\n\nMore text");

assert.equal(reconstructNotePages([]).pageCount, 0);
assert.equal(
  reconstructNotePages([
    { chunk_index: 0, heading: "[Page 7]", content: "Only text" },
  ]).pageCount,
  7,
  "sparse page markers still report the real page count"
);

const matches = findNoteMatches(pdfNote.pages, "page");
assert.ok(matches.length >= 3, "search should find every occurrence");
assert.equal(matches[0].pageIndex, 0);
assert.deepEqual(
  findNoteMatches(pdfNote.pages, "   "),
  [],
  "blank queries match nothing"
);

assert.deepEqual(splitHighlightedText("abcABCabc", "abc"), [
  { text: "abc", match: true },
  { text: "ABC", match: true },
  { text: "abc", match: true },
]);
assert.deepEqual(splitHighlightedText("abcABCabc", "b"), [
  { text: "a", match: false },
  { text: "b", match: true },
  { text: "cA", match: false },
  { text: "B", match: true },
  { text: "Ca", match: false },
  { text: "b", match: true },
  { text: "c", match: false },
]);
assert.deepEqual(splitHighlightedText("plain", ""), [
  { text: "plain", match: false },
]);
assert.deepEqual(
  splitHighlightedText("abcABCabc", "abc", { start: 6, end: 9 }),
  [
    { text: "abc", match: true },
    { text: "ABC", match: true },
    { text: "abc", match: true, active: true },
  ],
  "only the active match range is marked as the current match"
);
assert.deepEqual(
  splitHighlightedText("abcABCabc", "abc", { start: 1, end: 4 }),
  [
    { text: "abc", match: true },
    { text: "ABC", match: true },
    { text: "abc", match: true },
  ],
  "a range that does not line up with a match leaves every match inactive"
);

console.log("Vault note reader checks passed.");
