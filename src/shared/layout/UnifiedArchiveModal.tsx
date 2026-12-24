import { useEffect, useMemo, useState } from "react";
import {
  Archive,
  BookOpen,
  FolderKanban,
  GitBranch,
  LoaderCircle,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { CurriculumTree, Workspace } from "../../types/domain";
import type { WorkspaceDeletionSummary } from "../../db/repositories/workspaceRepo";
import {
  listAllArchivedConceptNodes,
  type ArchivedConceptNodeWithWorkspace,
} from "../../db/repositories/graphRepo";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";

type ArchiveFilter = "all" | "workspaces" | "curricula" | "concepts";

type DeleteTarget =
  | {
      kind: "workspace";
      workspace: Workspace;
      summary: WorkspaceDeletionSummary;
    }
  | {
      kind: "curriculum";
      tree: CurriculumTree;
    }
  | {
      kind: "concept";
      item: ArchivedConceptNodeWithWorkspace;
    };

function formatArchivedDate(timestamp: number | null | undefined): string {
  if (!timestamp) return "Archived";
  try {
    return `Archived ${new Date(timestamp).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    })}`;
  } catch {
    return "Archived";
  }
}

interface UnifiedArchiveModalProps {
  archivedWorkspaces: Workspace[];
  archivedCurriculumTrees: CurriculumTree[];
  onRestoreWorkspace: (id: string) => Promise<void>;
  onPermanentlyDeleteWorkspace: (id: string) => Promise<void>;
  onGetWorkspaceDeleteSummary: (id: string) => Promise<WorkspaceDeletionSummary>;
  onRestoreCurriculumTree: (id: string) => Promise<void>;
  onDeleteCurriculumTree: (id: string) => Promise<void>;
  onRestoreConcept: (workspaceId: string, nodeId: string) => Promise<void>;
  onDeleteConcept: (workspaceId: string, nodeId: string) => Promise<void>;
  onClose: () => void;
  onToast: (message: string) => void;
}

export function UnifiedArchiveModal({
  archivedWorkspaces,
  archivedCurriculumTrees,
  onRestoreWorkspace,
  onPermanentlyDeleteWorkspace,
  onGetWorkspaceDeleteSummary,
  onRestoreCurriculumTree,
  onDeleteCurriculumTree,
  onRestoreConcept,
  onDeleteConcept,
  onClose,
  onToast,
}: UnifiedArchiveModalProps) {
  const [filter, setFilter] = useState<ArchiveFilter>("all");
  const [query, setQuery] = useState("");
  const [archivedConcepts, setArchivedConcepts] = useState<
    ArchivedConceptNodeWithWorkspace[]
  >([]);
  const [loadingConcepts, setLoadingConcepts] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  useEffect(() => {
    let active = true;
    setLoadingConcepts(true);
    listAllArchivedConceptNodes()
      .then((items) => {
        if (active) setArchivedConcepts(items);
      })
      .catch((error: unknown) => {
        if (active) {
          onToast(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (active) setLoadingConcepts(false);
      });
    return () => {
      active = false;
    };
  }, [onToast]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !deleteTarget) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteTarget, onClose]);

  const needle = query.trim().toLowerCase();

  const filteredWorkspaces = useMemo(() => {
    if (!needle) return archivedWorkspaces;
    return archivedWorkspaces.filter(
      (workspace) =>
        workspace.title.toLowerCase().includes(needle) ||
        workspace.root_domain.toLowerCase().includes(needle)
    );
  }, [archivedWorkspaces, needle]);

  const filteredCurricula = useMemo(() => {
    if (!needle) return archivedCurriculumTrees;
    return archivedCurriculumTrees.filter((tree) =>
      tree.title.toLowerCase().includes(needle)
    );
  }, [archivedCurriculumTrees, needle]);

  const filteredConcepts = useMemo(() => {
    if (!needle) return archivedConcepts;
    return archivedConcepts.filter(
      ({ node, workspaceTitle }) =>
        node.title.toLowerCase().includes(needle) ||
        workspaceTitle.toLowerCase().includes(needle)
    );
  }, [archivedConcepts, needle]);

  const totalCount =
    archivedWorkspaces.length +
    archivedCurriculumTrees.length +
    archivedConcepts.length;

  const tabs: Array<{ id: ArchiveFilter; label: string; count: number }> = [
    { id: "all", label: "All", count: totalCount },
    { id: "workspaces", label: "Study spaces", count: archivedWorkspaces.length },
    {
      id: "curricula",
      label: "Curriculum maps",
      count: archivedCurriculumTrees.length,
    },
    { id: "concepts", label: "Concepts", count: archivedConcepts.length },
  ];

  const showWorkspaces = filter === "all" || filter === "workspaces";
  const showCurricula = filter === "all" || filter === "curricula";
  const showConcepts = filter === "all" || filter === "concepts";

  const visibleCount =
    (showWorkspaces ? filteredWorkspaces.length : 0) +
    (showCurricula ? filteredCurricula.length : 0) +
    (showConcepts ? filteredConcepts.length : 0);

  const handleRestoreWorkspace = async (workspace: Workspace) => {
    const key = `ws:${workspace.id}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await onRestoreWorkspace(workspace.id);
      onToast(`Restored "${workspace.title}".`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRequestDeleteWorkspace = async (workspace: Workspace) => {
    const key = `ws-prep:${workspace.id}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      const summary = await onGetWorkspaceDeleteSummary(workspace.id);
      setDeleteTarget({ kind: "workspace", workspace, summary });
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreCurriculum = async (tree: CurriculumTree) => {
    const key = `tree:${tree.id}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await onRestoreCurriculumTree(tree.id);
      onToast(`Restored "${tree.title}".`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreConcept = async (
    item: ArchivedConceptNodeWithWorkspace
  ) => {
    const key = `concept:${item.node.id}`;
    if (busyKey) return;
    setBusyKey(key);
    try {
      await onRestoreConcept(item.node.workspace_id, item.node.id);
      setArchivedConcepts((current) =>
        current.filter((entry) => entry.node.id !== item.node.id)
      );
      onToast(`Restored "${item.node.title}" to ${item.workspaceTitle}.`);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusyKey(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === "workspace") {
      await onPermanentlyDeleteWorkspace(deleteTarget.workspace.id);
      onToast(`Permanently deleted "${deleteTarget.workspace.title}".`);
    } else if (deleteTarget.kind === "curriculum") {
      await onDeleteCurriculumTree(deleteTarget.tree.id);
      onToast(`Permanently deleted "${deleteTarget.tree.title}".`);
    } else {
      await onDeleteConcept(
        deleteTarget.item.node.workspace_id,
        deleteTarget.item.node.id
      );
      setArchivedConcepts((current) =>
        current.filter((entry) => entry.node.id !== deleteTarget.item.node.id)
      );
      onToast(`Permanently deleted "${deleteTarget.item.node.title}".`);
    }
    setDeleteTarget(null);
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unified-archive-title"
        className="flex h-[min(640px,86vh)] w-full max-w-[760px] flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] text-[var(--color-ink)] shadow-[0_20px_56px_rgba(27,39,47,0.2)]"
      >
        <header className="flex items-center justify-between border-b border-[var(--color-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
              <Archive className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="unified-archive-title"
                  className="text-sm font-bold text-[var(--color-ink)]"
                >
                  Archive
                </h2>
                <span className="rounded-full bg-[var(--color-panel-subtle)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--color-muted)]">
                  {totalCount}
                </span>
              </div>
              <p className="text-[11px] text-[var(--color-muted)]">
                Restore or remove archived study spaces, curriculum maps, and concepts.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
            aria-label="Close archive"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-6 py-3">
          <div
            role="tablist"
            aria-label="Filter archived items"
            className="flex flex-wrap items-center gap-1"
          >
            {tabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? "bg-[var(--color-panel)] text-[var(--color-ink)] shadow-sm ring-1 ring-[var(--color-border)]"
                      : "text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] opacity-70">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex h-8 w-full items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[var(--color-muted)] sm:w-56">
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search archiveâ€¦"
              aria-label="Search archive"
              className="min-w-0 flex-1 bg-transparent text-xs text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear archive search"
                className="rounded p-0.5 hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-4 select-text">
          {loadingConcepts && totalCount === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-[var(--color-muted)]">
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" />
              Loading archiveâ€¦
            </div>
          ) : visibleCount === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-6 text-center">
              <Archive
                className="mb-2 h-6 w-6 text-[var(--color-muted)] opacity-60"
                aria-hidden="true"
              />
              <p className="text-xs font-semibold text-[var(--color-ink)]">
                {needle ? "No archived items match your search" : "Nothing in Archive"}
              </p>
              <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                {needle
                  ? "Try a different keyword or switch category tabs."
                  : "Archived study spaces, curriculum maps, and concepts will appear here."}
              </p>
            </div>
          ) : (
            <>
              {showWorkspaces && filteredWorkspaces.length > 0 && (
                <section aria-label="Archived study spaces" className="space-y-2">
                  <h3 className="font-mono text-[10px] font-semibold text-[var(--color-muted)]">
                    Study spaces ({filteredWorkspaces.length})
                  </h3>
                  <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
                    {filteredWorkspaces.map((workspace) => (
                      <div
                        key={workspace.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--color-panel-subtle)]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-panel-subtle)] text-[var(--color-muted)]">
                            <FolderKanban className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                              {workspace.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--color-muted)]">
                              {workspace.root_domain} Â·{" "}
                              {formatArchivedDate(workspace.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreWorkspace(workspace)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)] disabled:opacity-50"
                          >
                            {busyKey === `ws:${workspace.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Restore
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleRequestDeleteWorkspace(workspace)
                            }
                            aria-label={`Delete ${workspace.title} permanently`}
                            title="Delete permanently"
                            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            {busyKey === `ws-prep:${workspace.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {showCurricula && filteredCurricula.length > 0 && (
                <section
                  aria-label="Archived curriculum maps"
                  className="space-y-2"
                >
                  <h3 className="font-mono text-[10px] font-semibold text-[var(--color-muted)]">
                    Curriculum maps ({filteredCurricula.length})
                  </h3>
                  <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
                    {filteredCurricula.map((tree) => (
                      <div
                        key={tree.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--color-panel-subtle)]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-panel-subtle)] text-[var(--color-muted)]">
                            <GitBranch className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                              {tree.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--color-muted)]">
                              {formatArchivedDate(tree.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreCurriculum(tree)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)] disabled:opacity-50"
                          >
                            {busyKey === `tree:${tree.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Restore
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              setDeleteTarget({ kind: "curriculum", tree })
                            }
                            aria-label={`Delete ${tree.title} permanently`}
                            title="Delete permanently"
                            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {showConcepts && filteredConcepts.length > 0 && (
                <section aria-label="Archived concepts" className="space-y-2">
                  <h3 className="font-mono text-[10px] font-semibold text-[var(--color-muted)]">
                    Concepts ({filteredConcepts.length})
                  </h3>
                  <div className="divide-y divide-[var(--color-border)] overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
                    {filteredConcepts.map((item) => (
                      <div
                        key={item.node.id}
                        className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[var(--color-panel-subtle)]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-panel-subtle)] text-[var(--color-muted)]">
                            <BookOpen className="h-4 w-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[var(--color-ink)]">
                              {item.node.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--color-muted)]">
                              {item.workspaceTitle} Â·{" "}
                              {formatArchivedDate(item.node.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreConcept(item)}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 text-[11px] font-medium text-[var(--color-ink)] transition hover:bg-[var(--color-accent-soft)] hover:text-[var(--color-accent)] disabled:opacity-50"
                          >
                            {busyKey === `concept:${item.node.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" />
                            )}
                            Restore
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              setDeleteTarget({ kind: "concept", item })
                            }
                            aria-label={`Delete ${item.node.title} permanently`}
                            title="Delete permanently"
                            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {deleteTarget && (
        <ConfirmDeleteModal
          mode="delete"
          title={
            deleteTarget.kind === "workspace"
              ? "Permanently delete study space?"
              : deleteTarget.kind === "curriculum"
                ? "Permanently delete curriculum map?"
                : "Permanently delete concept?"
          }
          itemName={
            deleteTarget.kind === "workspace"
              ? deleteTarget.workspace.title
              : deleteTarget.kind === "curriculum"
                ? deleteTarget.tree.title
                : deleteTarget.item.node.title
          }
          description={
            deleteTarget.kind === "workspace"
              ? "This removes the study space and all its concepts, lessons, flashcards, and quizzes permanently. This can't be undone."
              : deleteTarget.kind === "curriculum"
                ? "This permanently removes the archived curriculum map and its subjects; linked study spaces and their study data stay unchanged. This can't be undone."
                : "This removes the concept, its lesson, flashcards, quiz, worked examples, connections, and board permanently. This can't be undone."
          }
          impactItems={
            deleteTarget.kind === "workspace"
              ? [
                  {
                    label: "Concepts",
                    value: deleteTarget.summary.conceptCount,
                  },
                  {
                    label: "Lessons",
                    value: deleteTarget.summary.hydratedLessonCount,
                  },
                  {
                    label: "Flashcards",
                    value: deleteTarget.summary.flashcardCount,
                  },
                  {
                    label: "Quiz attempts",
                    value: deleteTarget.summary.quizAttemptCount,
                  },
                ]
              : undefined
          }
          deleteLabel="Delete permanently"
          confirmationPhrase={
            deleteTarget.kind === "workspace"
              ? deleteTarget.workspace.title
              : deleteTarget.kind === "curriculum"
                ? deleteTarget.tree.title
                : undefined
          }
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
          onError={(error) =>
            onToast(error instanceof Error ? error.message : String(error))
          }
        />
      )}
    </>
  );
}


