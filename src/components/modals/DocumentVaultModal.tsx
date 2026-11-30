import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FileUp, Layers, RefreshCw, Search, Trash2, X } from "lucide-react";
import { ingestLocalFilePath } from "../../vault/ingestService";
import {
  countDocumentChunks,
  searchVaultFts,
  type RetrievedChunk,
  type StoredDocument,
} from "../../db/repositories/documentRepo";
import { useDebouncedValue } from "../../hooks/useDebouncedValue";
import { ConfirmDeleteModal } from "../ConfirmDeleteModal";
import { toUserErrorMessage } from "../../utils/errors";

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
      if (documentToDelete) setDocumentToDelete(null);
      else onClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [documentToDelete, isIngesting, onClose]);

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
          onToast(toUserErrorMessage(error, "Could not search vault."));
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
    try {
      const selected = await open({
        multiple: true,
        filters: [{ name: "Study Docs", extensions: ["pdf", "md", "txt"] }],
      });
      if (!selected) return;
      const paths = Array.isArray(selected) ? selected : [selected];
      for (const p of paths) {
        const res = await ingestLocalFilePath(p, workspaceId);
        if (res.deduplicated) {
          onToast(
            `Already indexed and available here: ${res.document.file_name}`
          );
        } else {
          onToast(`Added ${res.document.file_name} (${res.chunkCount} searchable sections)`);
        }
      }
      await onRefresh();
    } catch (err) {
      onToast(toUserErrorMessage(err, "Could not import document."));
    } finally {
      setIsIngesting(false);
    }
  };

  const requestRemoveDocument = async (document: StoredDocument) => {
    if (preparingDeleteId) return;
    setPreparingDeleteId(document.id);
    try {
      const chunkCount = await countDocumentChunks(document.id);
      setDocumentToDelete({ document, chunkCount });
    } catch (err) {
      onToast(toUserErrorMessage(err, "Could not inspect document."));
    } finally {
      setPreparingDeleteId(null);
    }
  };

  const confirmRemoveDocument = async () => {
    if (!documentToDelete) return;
    await onRemove(documentToDelete.document.id);
    onToast(
      `Removed ${documentToDelete.document.file_name} from the local vault.`
    );
    void onRefresh().catch((error: unknown) =>
      onToast(toUserErrorMessage(error, "Could not refresh documents."))
    );
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-vault-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#e1dfd9] bg-white p-6 shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-[#2c414f]">
            <Layers className="h-5 w-5 text-[#527a91]" />
            <span id="document-vault-title">Document Vault</span>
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
          Save PDFs, Markdown, or text notes on your device for instant full-text search.
        </p>

        <label className="mt-3 flex items-center gap-2 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-3 py-2 text-slate-500">
          <Search className="h-3.5 w-3.5" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search indexed notes"
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 outline-none placeholder:text-slate-400"
          />
          {isSearching && (
            <span className="text-[10px]" role="status">
              Searching…
            </span>
          )}
        </label>

        {debouncedQuery.trim() && (
          <div className="mt-2 max-h-36 space-y-1 overflow-y-auto">
            {searchResults.map((result) => (
              <article
                key={result.chunk_id}
                className="rounded-lg border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2"
              >
                <p className="text-[10px] font-semibold text-slate-700">
                  {result.file_name}
                  {result.heading ? ` · ${result.heading}` : ""}
                </p>
                <p className="mt-1 line-clamp-3 text-[10px] leading-4 text-slate-600">
                  {result.content}
                </p>
              </article>
            ))}
            {!isSearching && searchResults.length === 0 && (
              <p className="py-2 text-center text-[10px] text-slate-500">
                No matching notes.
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
          {isIngesting ? "Chunking & Indexing..." : "Import PDF / Markdown / TXT"}
        </button>

        <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
          {documents.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-500">
              No documents indexed yet.
            </p>
          ) : (
            documents.map((doc) => (
              <div
                key={doc.id}
                className="flex items-center justify-between rounded-xl border border-[#e5e5e0] bg-[#fbfaf8] px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-800">
                    {doc.file_name}
                  </p>
                  <p className="font-mono text-[9px] text-slate-500">
                    {doc.page_count} page{doc.page_count > 1 ? "s" : ""} • SHA-256{" "}
                    {doc.file_hash.slice(0, 10)}...
                  </p>
                </div>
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
      </div>
      {documentToDelete && (
        <ConfirmDeleteModal
          title="Delete document?"
          itemName={documentToDelete.document.file_name}
          description="The source document and its indexed text chunks will be permanently removed from the local vault."
          impactItems={[
            {
              label: "Linked search chunks",
              value: documentToDelete.chunkCount,
            },
          ]}
          onCancel={() => setDocumentToDelete(null)}
          onConfirm={confirmRemoveDocument}
          onError={(error) =>
            onToast(toUserErrorMessage(error, "Could not delete document."))
          }
        />
      )}
    </>
  );
}
