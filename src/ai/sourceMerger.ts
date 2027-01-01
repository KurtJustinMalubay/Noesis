import { estimateTokens, minifyContextText } from "./tokenOptimizer.ts";

export type SourceKind = "vault" | "web";

export type SourceOrigin =
  | "vault"
  | "wikipedia"
  | "wikibooks"
  | "mdn"
  | "arxiv"
  | "gemini-search"
  | "tavily"
  | "brave"
  | "searxng"
  | "web";

export type VaultCoverageTier = "strong" | "partial" | "none";

export interface SourcePassage {
  id: string;
  kind: SourceKind;
  origin: SourceOrigin;
  title: string;
  text: string;
  url?: string;
  fileName?: string;
  heading?: string | null;
  domain?: string;
  baseRank?: number;
  score?: number;
}

export interface PackedSourceContext {
  promptContext: string;
  citations: string[];
  coverageTier: VaultCoverageTier;
  usedSourceCount: number;
  estimatedTokens: number;
  selectedPassages: Array<SourcePassage & { citationIndex: number; score: number }>;
}

export const SOURCE_TOKEN_BUDGETS = {
  quick: 800,
  standard: 1100,
  detailed: 1400,
} as const;

const SPAM_DOMAINS = [
  "pinterest.com",
  "quora.com",
  "chegg.com",
  "coursehero.com",
  "studocu.com",
  "brainly.com",
  "answers.com",
  "ehow.com",
  "w3schools.com",
];

const HIGH_TRUST_DOMAINS = [
  "wikipedia.org",
  "wikibooks.org",
  "developer.mozilla.org",
  "arxiv.org",
  "openstax.org",
  "libretexts.org",
  "ocw.mit.edu",
  "stanford.edu",
  "python.org",
  "rust-lang.org",
  "doc.rust-lang.org",
  "cplusplus.com",
  "cppreference.com",
  "nodejs.org",
  "react.dev",
  "typescriptlang.org",
  "ietf.org",
  "w3.org",
  "nih.gov",
  "ncbi.nlm.nih.gov",
  "mathworld.wolfram.com",
  "khanacademy.org",
];

const TECH_DOC_DOMAINS = [
  "github.com",
  "github.io",
  "medium.com",
  "stackoverflow.com",
  "stackexchange.com",
  "geeksforgeeks.org",
  "baeldung.com",
  "realpython.com",
  "javascript.info",
  "brilliant.org",
  "refactoring.guru",
];

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "into", "your", "about", "what", "when",
  "where", "which", "how", "why", "who", "can", "will", "should", "would",
  "could", "more", "most", "some", "such", "than", "then", "them", "they",
  "their", "there", "these", "those", "also", "used", "using", "use", "one",
  "two", "all", "its", "may", "our", "out", "over", "each", "other", "page",
]);

export function extractDomainFromUrl(url?: string): string {
  if (!url) return "";
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export function extractQueryTerms(query: string): string[] {
  const matches = query.toLowerCase().match(/[\p{L}\p{N}_+-]{2,}/gu) ?? [];
  return Array.from(new Set(matches.filter((term) => !STOP_WORDS.has(term))));
}

function matchesDomainList(domain: string, list: readonly string[]): boolean {
  return list.some((entry) => domain === entry || domain.endsWith(`.${entry}`));
}

export function getSourceTierWeight(passage: Pick<SourcePassage, "kind" | "origin" | "domain" | "url">): number {
  if (passage.kind === "vault" || passage.origin === "vault") return 1.5;

  const domain = (passage.domain || extractDomainFromUrl(passage.url)).toLowerCase();
  if (domain && matchesDomainList(domain, SPAM_DOMAINS)) return 0.0;

  if (
    passage.origin === "wikipedia" ||
    passage.origin === "wikibooks" ||
    passage.origin === "mdn" ||
    passage.origin === "arxiv"
  ) {
    return 1.2;
  }

  if (domain) {
    if (
      domain.endsWith(".edu") ||
      domain.endsWith(".gov") ||
      domain.endsWith(".ac.uk") ||
      matchesDomainList(domain, HIGH_TRUST_DOMAINS)
    ) {
      return 1.2;
    }
    if (matchesDomainList(domain, TECH_DOC_DOMAINS)) {
      return 1.1;
    }
  }

  if (
    passage.origin === "tavily" ||
    passage.origin === "brave" ||
    passage.origin === "searxng"
  ) {
    return domain ? 0.9 : 0.8;
  }

  return 0.7;
}

function computeInfoDensity(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length < 12) return 0.25;
  if (words.length < 40) return 0.65;

  const linkMatches = (trimmed.match(/https?:\/\/\S+/g) ?? []).length;
  const linkRatio = linkMatches / Math.max(1, words.length);
  if (linkRatio > 0.15) return 0.5;

  const navBoilerplate = /\b(cookie policy|sign in|subscribe|all rights reserved|privacy policy|terms of service|accept all cookies)\b/gi;
  const boilerplateHits = (trimmed.match(navBoilerplate) ?? []).length;
  if (boilerplateHits >= 2) return 0.55;

  return 1.0;
}

function computeTermOverlap(passage: SourcePassage, queryTerms: string[]): number {
  if (queryTerms.length === 0) return 0.5;
  const titleTerms = new Set(
    `${passage.title} ${passage.heading ?? ""} ${passage.fileName ?? ""}`
      .toLowerCase()
      .match(/[\p{L}\p{N}_+-]{2,}/gu) ?? []
  );
  const bodyTerms = new Set(
    passage.text.toLowerCase().match(/[\p{L}\p{N}_+-]{2,}/gu) ?? []
  );

  let weightedHits = 0;
  for (const term of queryTerms) {
    if (titleTerms.has(term)) weightedHits += 1.25;
    else if (bodyTerms.has(term)) weightedHits += 0.85;
  }
  return Math.min(1.5, weightedHits / Math.max(1, queryTerms.length));
}

export function scoreSourcePassage(
  passage: SourcePassage,
  queryTerms: string[]
): number {
  const tierWeight = getSourceTierWeight(passage);
  if (tierWeight <= 0) return 0;

  const overlap = computeTermOverlap(passage, queryTerms);
  const density = computeInfoDensity(passage.text);
  const bm25Bonus =
    typeof passage.baseRank === "number" && Number.isFinite(passage.baseRank)
      ? Math.min(0.45, Math.max(0, Math.abs(passage.baseRank) * 0.08))
      : 0;

  return Number(((tierWeight * (0.35 + overlap + bm25Bonus)) * density).toFixed(4));
}

function buildWordTrigrams(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const trigrams = new Set<string>();
  if (words.length < 3) {
    if (words.length > 0) trigrams.add(words.join(" "));
    return trigrams;
  }
  for (let index = 0; index <= words.length - 3; index += 1) {
    trigrams.add(`${words[index]} ${words[index + 1]} ${words[index + 2]}`);
  }
  return trigrams;
}

export function computeTrigramJaccard(first: string, second: string): number {
  const a = buildWordTrigrams(first);
  const b = buildWordTrigrams(second);
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  for (const trigram of smaller) {
    if (larger.has(trigram)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function deduplicatePassages(
  passages: SourcePassage[],
  similarityThreshold = 0.65
): SourcePassage[] {
  const sorted = [...passages].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
  const kept: SourcePassage[] = [];

  for (const candidate of sorted) {
    if (!candidate.text.trim()) continue;
    const isDuplicate = kept.some((existing) => {
      if (
        candidate.url &&
        existing.url &&
        candidate.url === existing.url &&
        candidate.text.slice(0, 120) === existing.text.slice(0, 120)
      ) {
        return true;
      }
      return (
        computeTrigramJaccard(existing.text, candidate.text) >=
        similarityThreshold
      );
    });
    if (!isDuplicate) kept.push(candidate);
  }
  return kept;
}

export function evaluateVaultCoverage(
  vaultHits: Array<{
    file_name: string;
    heading?: string | null;
    content: string;
    rank?: number;
  }>,
  query: string
): VaultCoverageTier {
  if (vaultHits.length === 0) return "none";
  const queryTerms = extractQueryTerms(query);
  const passages: SourcePassage[] = vaultHits.map((hit, index) => ({
    id: `vault-${index}`,
    kind: "vault",
    origin: "vault",
    title: hit.heading ? `${hit.file_name} — ${hit.heading}` : hit.file_name,
    fileName: hit.file_name,
    heading: hit.heading ?? null,
    text: hit.content,
    baseRank: hit.rank,
  }));
  const scored = deduplicatePassages(
    passages.map((passage) => ({
      ...passage,
      score: scoreSourcePassage(passage, queryTerms),
    }))
  );
  const strongHits = scored.filter((passage) => (passage.score ?? 0) >= 1.15);
  if (strongHits.length >= 2) return "strong";
  if (scored.some((passage) => (passage.score ?? 0) >= 0.7)) return "partial";
  return "none";
}

export function formatSourceCitation(
  passage: Pick<SourcePassage, "kind" | "title" | "fileName" | "heading" | "url" | "domain">,
  index?: number
): string {
  const prefix = index ? `[${index}] ` : "";
  if (passage.kind === "vault") {
    const label = passage.heading
      ? `${passage.fileName ?? passage.title} — ${passage.heading}`
      : (passage.fileName ?? passage.title);
    return `${prefix}${label}`;
  }
  const host = passage.domain || extractDomainFromUrl(passage.url);
  if (passage.url) {
    return `${prefix}${passage.title}${host ? ` (${host})` : ""} — ${passage.url}`;
  }
  return `${prefix}${passage.title}${host ? ` (${host})` : ""}`;
}

export function getSourceTokenBudget(depth: "quick" | "standard" | "detailed"): number {
  return SOURCE_TOKEN_BUDGETS[depth];
}

function truncateTextToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return "";
  const normalized = minifyContextText(text);
  if (estimateTokens(normalized) <= maxTokens) return normalized;
  const maxChars = maxTokens * 4;
  const candidate = normalized.slice(0, maxChars);
  const paragraphEnd = candidate.lastIndexOf("\n\n");
  if (paragraphEnd > maxChars * 0.5) return candidate.slice(0, paragraphEnd).trim();
  const sentenceEnd = Math.max(
    candidate.lastIndexOf(". "),
    candidate.lastIndexOf(".\n")
  );
  if (sentenceEnd > maxChars * 0.55) return candidate.slice(0, sentenceEnd + 1).trim();
  const lastSpace = candidate.lastIndexOf(" ");
  return candidate.slice(0, lastSpace > 0 ? lastSpace : maxChars).trimEnd();
}

function escapeAttr(value: string): string {
  return value.replace(/"/g, "'").replace(/\s+/g, " ").trim().slice(0, 140);
}

export function packMergedSources(
  passages: SourcePassage[],
  query: string,
  maxTokens: number
): PackedSourceContext {
  if (passages.length === 0 || maxTokens <= 0) {
    return {
      promptContext: "",
      citations: [],
      coverageTier: "none",
      usedSourceCount: 0,
      estimatedTokens: 0,
      selectedPassages: [],
    };
  }

  const queryTerms = extractQueryTerms(query);
  const scored = passages
    .map((passage) => ({
      ...passage,
      domain: passage.domain || extractDomainFromUrl(passage.url),
      score: scoreSourcePassage(passage, queryTerms),
    }))
    .filter((passage) => passage.score > 0);

  const unique = deduplicatePassages(scored);
  const domainCounts = new Map<string, number>();
  const selected: Array<SourcePassage & { citationIndex: number; score: number }> = [];
  const blocks: string[] = [];
  let usedTokens = 0;

  for (const passage of unique) {
    if (usedTokens >= maxTokens) break;
    const isVault = passage.kind === "vault";
    const domainKey = isVault
      ? `vault:${passage.fileName ?? passage.title}`
      : passage.domain || passage.origin;
    const currentDomainCount = domainCounts.get(domainKey) ?? 0;
    if (!isVault && currentDomainCount >= 2) continue;

    const remaining = maxTokens - usedTokens;
    if (remaining < 60) break;

    const citationIndex = selected.length + 1;
    const title = escapeAttr(passage.title);
    const ref = isVault
      ? ""
      : escapeAttr(passage.url || passage.domain || passage.origin);
    const header = ref ? `[${citationIndex}] ${title} (${ref})` : `[${citationIndex}] ${title}`;
    const tagTokens = estimateTokens(header) + 2;
    const contentBudget = remaining - tagTokens;
    if (contentBudget < 35) break;

    const clipped = truncateTextToTokens(passage.text, contentBudget);
    if (!clipped) continue;

    const block = `${header}\n${clipped}`;
    const blockTokens = estimateTokens(block);
    blocks.push(block);
    usedTokens += blockTokens;
    domainCounts.set(domainKey, currentDomainCount + 1);
    selected.push({
      ...passage,
      score: passage.score ?? 0,
      citationIndex,
    });
  }

  const strongCount = selected.filter((item) => item.score >= 1.05).length;
  const coverageTier: VaultCoverageTier =
    strongCount >= 2
      ? "strong"
      : selected.length >= 1 && selected.some((item) => item.score >= 0.65)
        ? "partial"
        : "none";

  const citations = selected.map((item) =>
    formatSourceCitation(item, item.citationIndex)
  );

  return {
    promptContext: blocks.join("\n\n"),
    citations,
    coverageTier,
    usedSourceCount: selected.length,
    estimatedTokens: usedTokens,
    selectedPassages: selected,
  };
}

export interface GroundingStrategyInput {
  provider: "gemini" | "openai-compatible" | "opencode";
  webGroundingMode?: "auto" | "always" | "off";
  webSearchProvider?: "auto" | "keyless" | "brave" | "tavily" | "searxng";
  webSearchApiKey?: string;
  searxngBaseUrl?: string;
  geminiMonthlyGroundingCap?: number;
}

export interface GroundingStrategy {
  shouldFetchWeb: boolean;
  track: "none" | "gemini-grounding" | "rust-open" | "rust-byok";
}

export function resolveGroundingStrategy(
  settings: GroundingStrategyInput,
  vaultCoverage: VaultCoverageTier,
  monthlyGroundingQueries: number
): GroundingStrategy {
  const mode = settings.webGroundingMode ?? "auto";
  if (mode === "off") return { shouldFetchWeb: false, track: "none" };
  if (mode === "auto" && vaultCoverage === "strong") {
    return { shouldFetchWeb: false, track: "none" };
  }

  const searchProvider = settings.webSearchProvider ?? "auto";
  if (searchProvider === "tavily" || searchProvider === "brave") {
    return (settings.webSearchApiKey ?? "").trim()
      ? { shouldFetchWeb: true, track: "rust-byok" }
      : { shouldFetchWeb: true, track: "rust-open" };
  }
  if (searchProvider === "searxng") {
    return (settings.searxngBaseUrl ?? "").trim()
      ? { shouldFetchWeb: true, track: "rust-byok" }
      : { shouldFetchWeb: true, track: "rust-open" };
  }
  if (searchProvider === "keyless") {
    return { shouldFetchWeb: true, track: "rust-open" };
  }

  const cap = settings.geminiMonthlyGroundingCap ?? 4500;
  if (settings.provider === "gemini" && monthlyGroundingQueries < cap) {
    return { shouldFetchWeb: true, track: "gemini-grounding" };
  }
  return { shouldFetchWeb: true, track: "rust-open" };
}
