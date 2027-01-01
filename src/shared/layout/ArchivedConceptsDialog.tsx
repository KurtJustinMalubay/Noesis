import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Archive, LoaderCircle, RotateCcw, Trash2, X } from "lucide-react";
import type { GraphNode } from "../../types/domain";
import { listArchivedConceptNodes } from "../../db/repositories/graphRepo";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";
import { Button } from "../ui/Button";
import { ICON_STROKE_WIDTH } from "../ui/Icon";

interface ArchivedConceptsDialogProps {
  workspaceId: string;
  onRestore: (workspaceId: string, nodeId: string) => Promise<void>;
  onPermanentlyDelete: (workspaceId: string, nodeId: string) => Promise<void>;
  onClose: () => void;
  onToast: (message: string | null) => void;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ArchivedConceptsDialog({
  workspaceId,
  onRestore,
  onPermanentlyDelete,
  onClose,
  onToast,
}: ArchivedConceptsDialogProps) {
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GraphNode | null>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const onCloseRef = useRef(onClose);
  const deleteTargetRef = useRef(deleteTarget);
  onCloseRef.current = onClose;
  deleteTargetRef.current = deleteTarget;

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError(null);
    listArchivedConceptNodes(workspaceId)
      .then((archivedNodes) => {
        if (active) setNodes(archivedNodes);
      })
      .catch((error) => {
        if (active) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey, workspaceId]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deleteTargetRef.current) {
        onCloseRef.current();
        return;
      }
      if (deleteTargetRef.current) return;
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);

  const restoreNode = async (node: GraphNode) => {
    setBusyNodeId(node.id);
    try {
      await onRestore(workspaceId, node.id);
      onToast(`Restored "${node.title}".`);
    } catch (error) {
      onToast(errorMessage(error));
    } finally {
      setBusyNodeId(null);
      setRefreshKey((key) => key + 1);
    }
  };

  const confirmPermanentDelete = async () => {
    if (!deleteTarget) return;
    try {
      await onPermanentlyDelete(workspaceId, deleteTarget.id);
      onToast(`Permanently deleted "${deleteTarget.title}".`);
    } finally {
      setRefreshKey((key) => key + 1);
    }
  };

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[90] flex items-center justify-center bg-[var(--color-scrim)] p-4 backdrop-blur-[2px]"
        onClick={(event) => {
          if (event.target === event.currentTarget && !deleteTarget) onClose();
        }}
      >
        <section
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="archived-concepts-title"
          tabIndex={-1}
          className="w-full max-w-xl rounded-modal border border-hairline bg-overlay p-5 text-ink-1 shadow-overlay outline-none sm:p-6"
        >
          <header className="flex items-start justify-between gap-4 border-b border-hairline pb-3.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Archive
                  className="h-4 w-4 shrink-0 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                <h2
                  id="archived-concepts-title"
                  className="font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1"
                >
                  Archived concepts
                </h2>
              </div>
              <p className="mt-1 text-[13px] text-ink-2">
                Archived concepts stay in this study space until you remove them.
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Close archived concepts"
            >
              <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </Button>
          </header>

          <div className="mt-2 max-h-[55vh] overflow-y-auto">
            {isLoading ? (
              <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-ink-3">
                <LoaderCircle className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Loading archive…
              </div>
            ) : loadError ? (
              <p className="my-3 rounded-card border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-3 text-[13px] text-danger">
                Couldn't load archived concepts: {loadError}
              </p>
            ) : nodes.length === 0 ? (
              <p className="py-10 text-center text-[13px] text-ink-3">
                No archived concepts.
              </p>
            ) : (
              <div className="divide-y divide-hairline">
                {nodes.map((node) => (
                  <article
                    key={node.id}
                    className="flex items-center gap-3 py-3"
                  >
                    <Archive className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-[14px] font-medium text-ink-1">
                        {node.title}
                      </h3>
                      {node.summary_hint && (
                        <p className="mt-0.5 line-clamp-2 text-[12px] leading-4 text-ink-2">
                          {node.summary_hint}
                        </p>
                      )}
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-ink-3">
                        Archived{" "}
                        {node.archived_at
                          ? new Date(node.archived_at).toLocaleDateString()
                          : "recently"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyNodeId !== null || isLoading}
                      onClick={() => void restoreNode(node)}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-control text-ink-2 transition-colors hover:bg-accent-soft hover:text-accent disabled:opacity-50"
                      title="Restore concept"
                      aria-label={`Restore ${node.title}`}
                    >
                      {busyNodeId === node.id ? (
                        <LoaderCircle className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      ) : (
                        <RotateCcw className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={busyNodeId !== null || isLoading}
                      onClick={() => setDeleteTarget(node)}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:opacity-50"
                      title="Delete permanently"
                      aria-label={`Delete ${node.title} permanently`}
                    >
                      <Trash2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    </button>
                  </article>
                ))}
              </div>
            )}
          </div>

          <footer className="mt-4 flex justify-end border-t border-hairline pt-3.5">
            <Button variant="secondary" onClick={onClose}>
              Done
            </Button>
          </footer>
        </section>
      </div>
      {deleteTarget && (
        <ConfirmDeleteModal
          mode="delete"
          title="Delete concept permanently?"
          itemName={deleteTarget.title}
          description="This removes the concept, its lesson, flashcards, quiz, worked examples, connections, and board permanently. This can't be undone."
          deleteLabel="Delete permanently"
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmPermanentDelete}
          onError={(error) => onToast(errorMessage(error))}
        />
      )}
    </>,
    document.body
  );
}


