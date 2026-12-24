import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUp,
  Layers,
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
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";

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
      activeElement?.scrollIntoView({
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
    setIngestStage({ label: "Preparing importâ€¦" });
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
        } overflow-y-auto rounded-[var(--radius-card)] border border-[#e1dfd9] bg-white p-6 shadow-[0_24px_70px_rgba(27,39,47,0.2)]`}
      >
        {openedDocument ? (
          <div className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={closeNote}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-1.5 text-xs font-semibold text-[#527a91] transition hover:bg-[#f3f2ee]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Vault
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close document vault"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-[#f3f2ee] hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 flex items-start gap-2">
              <FileText
                className="mt-0.5 h-4 w-4 shrink-0 text-[#527a91]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2
                  id="document-vault-title"
                  className="break-words text-base font-bold text-[#2c414f]"
                >
                  {openedDocument.file_name}
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {displayedPageCount} page
                  {displayedPageCount === 1 ? "" : "s"} Â· extracted text only Â·
                  read-only
                </p>
              </div>
            </div>

            <label className="mt-3 flex items-center gap-2 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-3 py-2 text-slate-500">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <input
                value={noteQuery}
                onChange={(event) => setNoteQuery(event.target.value)}
                placeholder="Search this note"
                aria-label="Search this note"
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
              />
              {noteQuery && (
                <button
                  type="button"
                  onClick={() => setNoteQuery("")}
                  aria-label="Clear note search"
                  className="rounded p-0.5 hover:bg-[#eeece6]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </label>

            {debouncedNoteQuery.trim() && (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                <span role="status" aria-live="polite">
                  {noteMatches.length > 0
                    ? `Match ${Math.min(
                        activeMatchIndex + 1,
                        noteMatches.length
                      )} of ${noteMatches.length}`
                    : "No matches in this note"}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepMatch(-1)}
                    disabled={noteMatches.length === 0}
                    aria-label="Previous match"
                    className="rounded-md border border-[#dedfdc] p-1 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepMatch(1)}
                    disabled={noteMatches.length === 0}
                    aria-label="Next match"
                    className="rounded-md border border-[#dedfdc] p-1 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            {isLoadingNote ? (
              <div className="mt-4">
                <GenerationStatus label="Opening noteâ€¦" />
              </div>
            ) : noteError ? (
              <p
                role="alert"
                className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
              >
                {noteError}
              </p>
            ) : note && currentPage ? (
              <>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
                    disabled={pageIndex <= 0}
                    aria-label="Previous page"
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#dedfdc] px-2 text-[11px] font-semibold text-slate-600 disabled:opacity-40 sm:min-h-9"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Prev
                  </button>
                  <p
                    role="status"
                    aria-live="polite"
                    className="font-mono text-[10px] font-semibold tabular-nums text-slate-600"
                  >
                    Page {displayedPageNumber} of {displayedPageCount}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setPageIndex((index) =>
                        Math.min((note?.pages.length ?? 1) - 1, index + 1)
                      )
                    }
                    disabled={pageIndex >= note.pages.length - 1}
                    aria-label="Next page"
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#dedfdc] px-2 text-[11px] font-semibold text-slate-600 disabled:opacity-40 sm:min-h-9"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div
                  ref={noteTextRef}
                  className="mt-2 max-h-[52vh] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[#e5e5e0] bg-[#fbfaf8] p-4 text-[12px] leading-6 text-slate-700 select-text"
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
                        className={`rounded px-0.5 text-slate-900 ${
                          segment.active
                            ? "bg-amber-400 ring-2 ring-amber-500/40"
                            : "bg-amber-200/70"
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
              <p className="mt-4 text-center text-xs text-slate-500">
                No readable text in this document.
              </p>
            )}

            <p className="mt-3 text-[10px] leading-4 text-slate-500">
              Noesis keeps extracted text only; the original file is not stored.
              This note is read-only so search stays consistent.
            </p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-bold text-[#2c414f]">
                <Layers className="h-5 w-5 text-[#527a91]" />
                <span id="document-vault-title">Document vault</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close document vault"
                className="rounded-lg p-1 text-slate-400 transition hover:bg-[#f3f2ee] hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
              Noesis saves extracted text on this device for search, not the
              original file. Relevant text may be sent to your AI provider when
              needed.
            </p>

            <label className="mt-3 flex items-center gap-2 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-3 py-2 text-slate-500">
              <Search className="h-3.5 w-3.5" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search documents"
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
              />
            </label>

            {isSearching && (
              <GenerationStatus
                label="Searching your notesâ€¦"
                className="mt-2 px-2 py-1.5"
              />
            )}

            {debouncedQuery.trim() && (
              <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
                {searchResults.map((result) => {
                  const sourceDocument = documents.find(
                    (document) => document.id === result.doc_id
                  );
                  const resultBody = (
                    <>
                      <p className="text-[10px] font-semibold text-slate-700">
                        {result.file_name}
                        {result.heading ? ` Â· ${result.heading}` : ""}
                      </p>
                      <p className="mt-1 line-clamp-3 text-[10px] leading-4 text-slate-600">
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
                      className="block w-full rounded-lg border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2 text-left transition hover:border-[#9cb9cb] hover:bg-[#f3f7f9]"
                    >
                      {resultBody}
                    </button>
                  ) : (
                    <article
                      key={result.chunk_id}
                      className="rounded-lg border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2"
                    >
                      {resultBody}
                    </article>
                  );
                })}
                {!isSearching && searchResults.length === 0 && (
                  <p className="py-2 text-center text-[10px] text-slate-500">
                    No matching documents.
                  </p>
                )}
              </div>
            )}

            <button
              disabled={isIngesting}
              onClick={handlePickFiles}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-[#9cb9cb] bg-[#f0f6f9] py-3 text-xs font-semibold text-[#326a8a] transition hover:bg-[#e7f0f4] disabled:opacity-50"
            >
              <FileUp className="h-4 w-4" />
              {isIngesting ? "Addingâ€¦" : "Add documents"}
            </button>

            {isIngesting && (
              <GenerationStatus
                label={ingestStage?.label ?? "Preparing importâ€¦"}
                detail={ingestStage?.detail}
                className="mt-2"
              />
            )}

            {lastImported && !isIngesting && (
              <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2">
                <p className="min-w-0 truncate text-[11px] text-slate-600">
                  Added â€œ{lastImported.file_name}â€.
                </p>
                <button
                  type="button"
                  onClick={() => void openNote(lastImported)}
                  className="shrink-0 rounded-lg border border-[#9cb9cb] bg-[#f0f6f9] px-2.5 py-1 text-[11px] font-semibold text-[#326a8a] transition hover:bg-[#e7f0f4]"
                >
                  Open note
                </button>
              </div>
            )}

            <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
              {documents.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No documents yet.
                </p>
              ) : (
                documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => void openNote(doc)}
                      aria-label={`Open note ${doc.file_name}`}
                      className="min-h-11 min-w-0 flex-1 rounded text-left transition hover:text-[#326a8a]"
                    >
                      <p className="truncate text-xs font-semibold text-slate-800">
                        {doc.file_name}
                      </p>
                      <p className="font-mono text-[9px] text-slate-500">
                        {doc.page_count} page{doc.page_count === 1 ? "" : "s"} Â·
                        Open note
                      </p>
                    </button>
                    <button
                      type="button"
                      disabled={preparingDeleteId !== null}
                      onClick={() => void requestRemoveDocument(doc)}
                      aria-label={`Delete ${doc.file_name}`}
                      className="rounded p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-700 disabled:cursor-wait disabled:opacity-50"
                    >
                      {preparingDeleteId === doc.id ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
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

