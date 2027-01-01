import assert from "node:assert/strict";
import {
  computeTrigramJaccard,
  deduplicatePassages,
  evaluateVaultCoverage,
  getSourceTierWeight,
  getSourceTokenBudget,
  packMergedSources,
  scoreSourcePassage,
  type SourcePassage,
} from "../src/ai/sourceMerger.ts";

// 1. Source tier weights: Vault > authoritative open/edu > tech docs > generic > spam(0)
assert.equal(
  getSourceTierWeight({ kind: "vault", origin: "vault" }),
  1.5
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "wikipedia", url: "https://en.wikipedia.org/wiki/Linked_list" }),
  1.2
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "mdn", url: "https://developer.mozilla.org/en-US/docs/Web/JavaScript" }),
  1.2
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "web", url: "https://ocw.mit.edu/courses/6-006" }),
  1.2
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "web", url: "https://randomblog.example/linked-list" }),
  0.7
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "web", url: "https://www.quora.com/What-is-a-linked-list" }),
  0.0
);
assert.equal(
  getSourceTierWeight({ kind: "web", origin: "web", url: "https://www.pinterest.com/pin/1234" }),
  0.0
);

// 2. Vault coverage gate
const strongVaultHits = [
  {
    file_name: "ds_notes.pdf",
    heading: "Linked List Basics",
    content:
      "A linked list stores nodes sequentially via pointers. Each node holds data and a next reference. Head points to the first node, while the last node points to null. Insertion at the head runs in constant time.",
    rank: -4.2,
  },
  {
    file_name: "ds_notes.pdf",
    heading: "Linked List Operations",
    content:
      "Traversal of a singly linked list starts at head and follows next pointers until null. Searching by value takes linear time O(n), and deletion after a known node takes O(1) by updating the next pointer.",
    rank: -3.5,
  },
];
assert.equal(
  evaluateVaultCoverage(strongVaultHits, "linked list node head pointer"),
  "strong"
);
assert.equal(evaluateVaultCoverage([], "linked list"), "none");

// 3. Scoring prioritizes Vault over Wikipedia and Wikipedia over generic blog, drops spam
const baseText =
  "A linked list is a linear collection of nodes where each node stores a value and a pointer reference to the next node in memory. Inserting at the head updates pointers in constant time without shifting contiguous array elements.";
const passages: SourcePassage[] = [
  {
    id: "spam",
    kind: "web",
    origin: "web",
    title: "Quora Linked Lists",
    url: "https://quora.com/linked-list",
    text: baseText,
  },
  {
    id: "blog",
    kind: "web",
    origin: "web",
    title: "Random Blog Linked Lists",
    url: "https://randomblog.example/linked-lists",
    text: baseText + " Extra blog commentary about interviews.",
  },
  {
    id: "wiki",
    kind: "web",
    origin: "wikipedia",
    title: "Linked list",
    url: "https://en.wikipedia.org/wiki/Linked_list",
    text: baseText + " Arrays offer better CPU cache locality due to contiguous layout.",
  },
  {
    id: "vault",
    kind: "vault",
    origin: "vault",
    title: "ds_notes.pdf — Linked lists",
    fileName: "ds_notes.pdf",
    heading: "Linked lists",
    text: baseText + " Covered in lecture 4 with doubly linked list deletion.",
    baseRank: -3.0,
  },
];

const terms = ["linked", "list", "node", "pointer"];
const scores = passages.map((p) => ({ id: p.id, score: scoreSourcePassage(p, terms) }));
assert.equal(scores.find((s) => s.id === "spam")?.score, 0);
assert.ok(
  (scores.find((s) => s.id === "vault")?.score ?? 0) >
    (scores.find((s) => s.id === "wiki")?.score ?? 0)
);
assert.ok(
  (scores.find((s) => s.id === "wiki")?.score ?? 0) >
    (scores.find((s) => s.id === "blog")?.score ?? 0)
);

// 4. Trigram deduplication drops near-duplicate lower-scored passage
const similarity = computeTrigramJaccard(baseText, baseText + " minor tail");
assert.ok(similarity >= 0.65, `expected similarity >= 0.65, got ${similarity}`);
const deduped = deduplicatePassages([
  { ...passages[3], score: 3.0 },
  { ...passages[2], score: 2.0 },
]);
assert.equal(deduped.length, 1);
assert.equal(deduped[0].id, "vault");

// 5. Packing respects tight token caps and assigns sequential [n] citations
assert.equal(getSourceTokenBudget("quick"), 800);
assert.equal(getSourceTokenBudget("standard"), 1100);
assert.equal(getSourceTokenBudget("detailed"), 1400);

const longPassages: SourcePassage[] = [
  {
    id: "v1",
    kind: "vault",
    origin: "vault",
    title: "Lecture 1 — Memory Layout",
    fileName: "lecture1.pdf",
    heading: "Memory Layout",
    text: Array.from({ length: 120 }, () => "Pointer references connect heap allocated linked list nodes sequentially.").join(" "),
    baseRank: -2.0,
  },
  {
    id: "w1",
    kind: "web",
    origin: "wikipedia",
    title: "Linked list",
    url: "https://en.wikipedia.org/wiki/Linked_list",
    text: Array.from({ length: 120 }, () => "Cache locality favors dynamic arrays over singly linked structures during scans.").join(" "),
  },
  {
    id: "w2",
    kind: "web",
    origin: "wikibooks",
    title: "Data Structures/Linked Lists",
    url: "https://en.wikibooks.org/wiki/Data_Structures/Linked_Lists",
    text: Array.from({ length: 120 }, () => "Doubly linked lists maintain previous and next pointers for constant time deletion.").join(" "),
  },
];

const packedQuick = packMergedSources(longPassages, "linked list pointers cache", 800);
assert.ok(packedQuick.estimatedTokens <= 800, `budget exceeded: ${packedQuick.estimatedTokens}`);
assert.ok(packedQuick.usedSourceCount >= 1);
assert.ok(packedQuick.citations[0].startsWith("[1] "));
assert.ok(packedQuick.promptContext.includes("[1] "));
assert.ok(!packedQuick.promptContext.includes("<source "));
assert.ok(!packedQuick.promptContext.includes("quora.com"));

console.log("Source merger checks passed.");
