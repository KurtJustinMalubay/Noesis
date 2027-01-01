import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";
import {
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  FileUp,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ingestLocalFilePath, type IngestStage } from "../../../components/../vault/ingestService";
import {
  countDocumentChunks,
  getDocumentChunks,
  searchVaultFts,
  type RetrievedChunk,
  type StoredDocument,
} from "../../../components/../db/repositories/documentRepo";
import {
  findNoteMatches,
  reconstructNotePages,
  splitHighlightedText,
  type ReconstructedNote,
} from "../../../components/../vault/noteReader";
import { useDebouncedValue } from "../../../components/../hooks/useDebouncedValue";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { shouldReduceMotion } from "../../../components/../utils/motionProfile";
import { Button } from "../../../shared/ui/Button";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";

export interface DocumentVaultModalProps {
  workspaceId: string | null;
  documents: StoredDocument[];
  onRefresh: () => Promise<void>;
  onRemove: (docId: string) => Promise<void>;
  onToast: (msg: string) => void;
  onClose: () => void;
}

export function DocumentVaultModal({
  workspaceId,
  documents,
  onRefresh,
  onRemove,
  onToast,
  onClose,
}: DocumentVaultModalProps) {
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestStage, setIngestStage] = useState<IngestStage | null>(null);
  const [lastImported, setLastImported] = useState<StoredDocument | null>(null);
  const [documentToDelete, setDocumentToDelete] = useState<{
    document: StoredDocument;
    chunkCount: number;
  } | null>(null);
  const [preparingDeleteId, setPreparingDeleteId] = useState<string | null>(
    null
  );
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const [searchResults, setSearchResults] = useState<RetrievedChunk[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchRequestId = useRef(0);

  const [openedDocument, setOpenedDocument] = useState<StoredDocument | null>(
    null
  );
  const [note, setNote] = useState<ReconstructedNote | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [isLoadingNote, setIsLoadingNote] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [noteQuery, setNoteQuery] = useState("");
  const debouncedNoteQuery = useDebouncedValue(noteQuery);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const noteRequestId = useRef(0);
  const noteTextRef = useRef<HTMLDivElement | null>(null);

  const noteMatches = useMemo(
    () => (note ? findNoteMatches(note.pages, debouncedNoteQuery) : []),
    [note, debouncedNoteQuery]
  );
  const activeMatch = noteMatches[activeMatchIndex] ?? null;
  const activePageRange =
    activeMatch && activeMatch.pageIndex === pageIndex ? activeMatch : undefined;

  const openNote = async (document: StoredDocument) => {
    const requestId = ++noteRequestId.current;
    setOpenedDocument(document);
    setNote(null);
    setNoteError(null);
    setIsLoadingNote(true);
    setPageIndex(0);
    setNoteQuery("");
    setActiveMatchIndex(0);
    try {
      const chunks = await getDocumentChunks(document.id);
      if (requestId !== noteRequestId.current) return;
      const reconstructed = reconstructNotePages(chunks);
      setNote(reconstructed);
      if (reconstructed.pages.length === 0) {
        setNoteError("This document has no readable text yet.");
      }
    } catch (error) {
      if (requestId === noteRequestId.current) {
        setNoteError(toUserErrorMessage(error, "Couldn't open this note."));
      }
    } finally {
      if (requestId === noteRequestId.current) setIsLoadingNote(false);
    }
  };

  useEffect(() => {
    if (!debouncedNoteQuery.trim() || !note) return;
    const matches = findNoteMatches(note.pages, debouncedNoteQuery);
    if (matches.length === 0) return;
    setActiveMatchIndex(0);
    setPageIndex(matches[0].pageIndex);
  }, [debouncedNoteQuery, note]);

  useEffect(() => {
    if (!activeMatch) return;
    const frame = window.requestAnimationFrame(() => {
      const activeElement =
        noteTextRef.current?.querySelector<HTMLElement>("[data-active-match]");
      scrollWithinContainer(activeElement, {
        block: "center",
        behavior: shouldReduceMotion() ? "auto" : "smooth",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeMatchIndex, pageIndex, debouncedNoteQuery]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isIngesting) return;
      if (
        document.querySelector(
          "[data-confirm-delete], [data-exit-confirmation]"
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      if (documentToDelete) {
        setDocumentToDelete(null);
      } else if (openedDocument) {
        noteRequestId.current += 1;
        setOpenedDocument(null);
        setNote(null);
        setNoteError(null);
        setNoteQuery("");
        setPageIndex(0);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [documentToDelete, isIngesting, onClose, openedDocument]);

  useEffect(() => {
    const requestId = ++searchRequestId.current;
    if (!debouncedQuery.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    void searchVaultFts(debouncedQuery, 8, workspaceId ?? undefined)
      .then((results) => {
        if (requestId === searchRequestId.current) setSearchResults(results);
      })
      .catch((error: unknown) => {
        if (requestId === searchRequestId.current) {
          onToast(toUserErrorMessage(error, "Couldn't search documents."));
        }
      })
      .finally(() => {
        if (requestId === searchRequestId.current) setIsSearching(false);
      });

    return () => {
      searchRequestId.current += 1;
    };
  }, [debouncedQuery, onToast, workspaceId]);

  const handlePickFiles = async () => {
    setIsIngesting(true);
    setIngestStage({ label: "Preparing import…" });
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: "PDF / Markdown / TXT", extensions: ["pdf", "md", "txt"] }],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const p of paths) {
        const res = await ingestLocalFilePath(
          p,
          workspaceId,
          false,
          setIngestStage
        );
        setLastImported(res.document);
        if (res.deduplicated) {
          onToast(`Already added here: "${res.document.file_name}".`);
        } else {
          onToast(`Added "${res.document.file_name}".`);
        }
      }
      await onRefresh();
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't add document."));
    } finally {
      setIsIngesting(false);
      setIngestStage(null);
    }
  };

  const requestRemoveDocument = async (document: StoredDocument) => {
    if (preparingDeleteId) return;
    setPreparingDeleteId(document.id);
    try {
      const chunkCount = await countDocumentChunks(document.id);
      setDocumentToDelete({ document, chunkCount });
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't check document."));
    } finally {
      setPreparingDeleteId(null);
    }
  };

  const confirmRemoveDocument = async () => {
    if (!documentToDelete) return;
    await onRemove(documentToDelete.document.id);
    if (lastImported?.id === documentToDelete.document.id) setLastImported(null);
    onToast(`Removed "${documentToDelete.document.file_name}".`);
    void onRefresh().catch((error: unknown) =>
      onToast(toUserErrorMessage(error, "Couldn't refresh documents."))
    );
  };

  const closeNote = () => {
    noteRequestId.current += 1;
    setOpenedDocument(null);
    setNote(null);
    setNoteError(null);
    setIsLoadingNote(false);
    setNoteQuery("");
    setPageIndex(0);
    setActiveMatchIndex(0);
  };

  const stepMatch = (delta: number) => {
    if (noteMatches.length === 0) return;
    const next =
      (activeMatchIndex + delta + noteMatches.length) % noteMatches.length;
    setActiveMatchIndex(next);
    setPageIndex(noteMatches[next].pageIndex);
  };

  const currentPage = note?.pages[pageIndex] ?? null;
  const displayedPageNumber = currentPage?.pageNumber ?? pageIndex + 1;
  const displayedPageCount = note?.pageCount || note?.pages.length || 0;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-vault-title"
        className={`max-h-[90vh] w-full ${
          openedDocument ? "max-w-2xl" : "max-w-lg"
        } overflow-y-auto rounded-modal border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay sm:p-6`}
      >
        {openedDocument ? (
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" onClick={closeNote}>
                <ChevronLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Vault
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close document vault"
              >
                <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </Button>
            </div>

            <div className="mt-2.5 flex items-start gap-2.5">
              <FileText
                className="mt-1 h-4 w-4 shrink-0 text-ink-3"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2
                  id="document-vault-title"
                  className="break-words font-serif text-[20px] font-medium leading-snug tracking-[-0.015em] text-ink-1"
                >
                  {openedDocument.file_name}
                </h2>
                <p className="mt-0.5 text-[12px] text-ink-3">
                  <span className="font-mono tabular-nums">{displayedPageCount}</span>{" "}
                  page{displayedPageCount === 1 ? "" : "s"} · extracted text · read-only
                </p>
              </div>
            </div>

            <label className="mt-3.5 flex items-center gap-2 rounded-control border border-hairline bg-well px-3 py-2 text-ink-3 focus-within:border-[var(--color-accent)]">
              <Search className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <input
                value={noteQuery}
                onChange={(event) => setNoteQuery(event.target.value)}
                placeholder="Search this note"
                aria-label="Search this note"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink-1 outline-none placeholder:text-ink-3"
              />
              {noteQuery && (
                <button
                  type="button"
                  onClick={() => setNoteQuery("")}
                  aria-label="Clear note search"
                  className="rounded-xs p-0.5 text-ink-3 transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1"
                >
                  <X className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                </button>
              )}
            </label>

            {debouncedNoteQuery.trim() && (
              <div className="mt-2 flex items-center justify-between gap-2 text-[12px] text-ink-3">
                <span role="status" aria-live="polite" className="font-mono tabular-nums">
                  {noteMatches.length > 0
                    ? `Match ${Math.min(
                        activeMatchIndex + 1,
                        noteMatches.length
                      )} of ${noteMatches.length}`
                    : "No matches in this note"}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => stepMatch(-1)}
                    disabled={noteMatches.length === 0}
                    aria-label="Previous match"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="secondary"
                    size="icon"
                    onClick={() => stepMatch(1)}
                    disabled={noteMatches.length === 0}
                    aria-label="Next match"
                  >
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}

            {isLoadingNote ? (
              <div className="mt-4">
                <GenerationStatus label="Opening note…" />
              </div>
            ) : noteError ? (
              <p
                role="alert"
                className="mt-4 rounded-card border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] px-3 py-2 text-[13px] text-danger"
              >
                {noteError}
              </p>
            ) : note && currentPage ? (
              <>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
                    disabled={pageIndex <= 0}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    Prev
                  </Button>
                  <p
                    role="status"
                    aria-live="polite"
                    className="font-mono text-[12px] tabular-nums text-ink-3"
                  >
                    {displayedPageNumber} / {displayedPageCount}
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setPageIndex((index) =>
                        Math.min((note?.pages.length ?? 1) - 1, index + 1)
                      )
                    }
                    disabled={pageIndex >= note.pages.length - 1}
                    aria-label="Next page"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  </Button>
                </div>

                <div
                  ref={noteTextRef}
                  className="mt-2.5 max-h-[52vh] overflow-y-auto whitespace-pre-wrap break-words rounded-card border border-hairline bg-well p-4 text-[13px] leading-6 text-ink-1 select-text"
                >
                  {splitHighlightedText(
                    currentPage.text,
                    debouncedNoteQuery,
                    activePageRange
                  ).map((segment, index) =>
                    segment.match ? (
                      <mark
                        key={index}
                        data-active-match={segment.active ? "true" : undefined}
                        className={`rounded-xs px-0.5 text-ink-1 ${
                          segment.active
                            ? "bg-[color-mix(in_srgb,var(--color-warning)_40%,var(--surface-raised))] ring-1 ring-[var(--color-warning)]"
                            : "bg-[var(--color-warning-soft)]"
                        }`}
                      >
                        {segment.text}
                      </mark>
                    ) : (
                      <span key={index}>{segment.text}</span>
                    )
                  )}
                </div>
              </>
            ) : (
              <p className="mt-4 text-center text-[13px] text-ink-3">
                No readable text in this document.
              </p>
            )}

            <p className="mt-3 text-[12px] leading-4 text-ink-3">
              Extracted text only — original files are not stored. Read-only to keep search consistent.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <h2
                  id="document-vault-title"
                  className="font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1"
                >
                  Document vault
                </h2>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                aria-label="Close document vault"
              >
                <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </Button>
            </div>
            <p className="mt-1 text-[13px] leading-5 text-ink-2">
              Extracted text is saved on this device for search. Relevant passages may be sent to your AI provider when needed.
            </p>

            <label className="mt-3.5 flex items-center gap-2 rounded-control border border-hairline bg-well px-3 py-2 text-ink-3 focus-within:border-[var(--color-accent)]">
              <Search className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search documents"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink-1 outline-none placeholder:text-ink-3"
              />
            </label>

            {isSearching && (
              <GenerationStatus
                label="Searching your notes…"
                className="mt-2 px-2 py-1.5"
              />
            )}

            {debouncedQuery.trim() && (
              <div className="mt-2 max-h-40 divide-y divide-hairline overflow-y-auto border-y border-hairline">
                {searchResults.map((result) => {
                  const sourceDocument = documents.find(
                    (document) => document.id === result.doc_id
                  );
                  const resultBody = (
                    <>
                      <p className="text-[12px] font-medium text-ink-1">
                        {result.file_name}
                        {result.heading ? ` · ${result.heading}` : ""}
                      </p>
                      <p className="mt-0.5 line-clamp-3 text-[12px] leading-4 text-ink-2">
                        {result.content}
                      </p>
                    </>
                  );
                  return sourceDocument ? (
                    <button
                      key={result.chunk_id}
                      type="button"
                      onClick={() => void openNote(sourceDocument)}
                      aria-label={`Open note ${result.file_name}`}
                      className="block w-full px-1 py-2.5 text-left transition-colors hover:bg-[var(--color-hover)]"
                    >
                      {resultBody}
                    </button>
                  ) : (
                    <article
                      key={result.chunk_id}
                      className="px-1 py-2.5"
                    >
                      {resultBody}
                    </article>
                  );
                })}
                {!isSearching && searchResults.length === 0 && (
                  <p className="py-3 text-center text-[12px] text-ink-3">
                    No matching documents.
                  </p>
                )}
              </div>
            )}

            <button
              type="button"
              disabled={isIngesting}
              onClick={handlePickFiles}
              className="mt-3.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-control border border-dashed border-strong-line bg-well py-2.5 text-[13px] font-medium text-ink-1 transition-colors hover:border-[var(--color-accent)] hover:text-accent disabled:opacity-50"
            >
              <FileUp className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              {isIngesting ? "Adding…" : "Add documents"}
            </button>

            {isIngesting && (
              <GenerationStatus
                label={ingestStage?.label ?? "Preparing import…"}
                detail={ingestStage?.detail}
                className="mt-2"
              />
            )}

            {lastImported && !isIngesting && (
              <div className="mt-2.5 flex items-center justify-between gap-2 border-b border-hairline pb-2.5">
                <p className="min-w-0 truncate text-[12px] text-ink-2">
                  Added “{lastImported.file_name}”.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void openNote(lastImported)}
                >
                  Open note
                </Button>
              </div>
            )}

            <div className="mt-3 max-h-60 divide-y divide-hairline overflow-y-auto border-t border-hairline">
              {documents.length === 0 ? (
                <p className="py-6 text-center text-[13px] text-ink-3">
                  No documents yet.
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => void openNote(doc)}
                      aria-label={`Open note ${doc.file_name}`}
                      className="min-h-11 min-w-0 flex-1 rounded-control text-left transition-colors hover:text-accent shell:min-h-0"
                    >
                      <p className="truncate text-[14px] font-medium text-ink-1">
                        {doc.file_name}
                      </p>
                      <p className="mt-0.5 text-[12px] text-ink-3">
                        <span className="font-mono tabular-nums">{doc.page_count}</span>{" "}
                        page{doc.page_count === 1 ? "" : "s"}
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={preparingDeleteId !== null}
                      onClick={() => void requestRemoveDocument(doc)}
                      aria-label={`Delete ${doc.file_name}`}
                      className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:cursor-wait disabled:opacity-50 shell:h-8 shell:w-8 shell:min-h-0 shell:min-w-0"
                    >
                      {preparingDeleteId === doc.id ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
      {documentToDelete && (
        <ConfirmDeleteModal
          title="Delete document?"
          itemName={documentToDelete.document.file_name}
          description="The document and its searchable text will be removed."
          impactItems={[
            {
              label: "Searchable parts",
              value: documentToDelete.chunkCount,
            },
          ]}
          onCancel={() => setDocumentToDelete(null)}
          onConfirm={confirmRemoveDocument}
          onError={(error) =>
            onToast(toUserErrorMessage(error, "Couldn't delete document."))
          }
        />
      )}
    </>
  );
}

