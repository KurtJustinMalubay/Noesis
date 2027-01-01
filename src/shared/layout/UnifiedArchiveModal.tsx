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
import { Button } from "../ui/Button";
import { ICON_STROKE_WIDTH } from "../ui/Icon";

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
        className="fixed inset-0 flex h-[100dvh] w-full flex-col overflow-hidden rounded-none border-0 bg-overlay pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-ink-1 shadow-overlay shell:static shell:h-[min(640px,86vh)] shell:max-w-3xl shell:rounded-modal shell:border shell:border-hairline shell:pt-0 shell:pb-0"
      >
        <header className="flex items-start justify-between gap-3 px-5 py-4 shell:px-6">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <h2
                id="unified-archive-title"
                className="font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1"
              >
                Archive
              </h2>
              <span className="font-mono text-[12px] tabular-nums text-ink-3">
                {totalCount}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-ink-2">
              Restore or permanently remove archived study spaces, curriculum maps, and concepts.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close archive"
          >
            <X className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </Button>
        </header>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline px-5 pb-2.5 shell:px-6 shell:pb-0">
          <div
            role="tablist"
            aria-label="Filter archived items"
            className="flex flex-wrap items-center gap-4"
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
                  className={`relative inline-flex min-h-11 items-center gap-1.5 border-b-2 pb-2 pt-1 text-[13px] font-medium transition-colors shell:min-h-0 shell:pb-3 ${
                    active
                      ? "border-[var(--color-accent)] text-ink-1"
                      : "border-transparent text-ink-3 hover:text-ink-1"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[11px] tabular-nums text-ink-3">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex h-10 w-full items-center gap-2 rounded-control border border-hairline bg-well px-2.5 text-ink-3 focus-within:border-[var(--color-accent)] sm:w-56 shell:mb-2 shell:h-8">
            <Search className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search archive…"
              aria-label="Search archive"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink-1 outline-none placeholder:text-ink-3"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear archive search"
                className="grid min-h-8 min-w-8 place-items-center rounded-xs hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0 shell:min-w-0 shell:p-0.5"
              >
                <X className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-4 select-text shell:px-6">
          {loadingConcepts && totalCount === 0 ? (
            <div className="flex h-40 items-center justify-center text-[13px] text-ink-3">
              <LoaderCircle className="mr-2 h-4 w-4 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              Loading archive…
            </div>
          ) : visibleCount === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center p-6 text-center">
              <Archive
                className="mb-2.5 h-5 w-5 text-ink-4"
                strokeWidth={ICON_STROKE_WIDTH}
                aria-hidden="true"
              />
              <p className="text-[14px] font-medium text-ink-1">
                {needle ? "No archived items match your search" : "Nothing in Archive"}
              </p>
              <p className="mt-1 text-[13px] text-ink-3">
                {needle
                  ? "Try a different keyword or switch category tabs."
                  : "Archived study spaces, curriculum maps, and concepts appear here."}
              </p>
            </div>
          ) : (
            <>
              {showWorkspaces && filteredWorkspaces.length > 0 && (
                <section aria-label="Archived study spaces">
                  <h3 className="mb-1 flex items-baseline gap-2 text-[12px] font-medium text-ink-3">
                    <span>Study spaces</span>
                    <span className="font-mono tabular-nums">{filteredWorkspaces.length}</span>
                  </h3>
                  <div className="divide-y divide-hairline border-t border-hairline">
                    {filteredWorkspaces.map((workspace) => (
                      <div
                        key={workspace.id}
                        className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-[var(--color-hover)]/40"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <FolderKanban className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-medium text-ink-1">
                              {workspace.title}
                            </p>
                            <p className="truncate text-[12px] text-ink-3">
                              {workspace.root_domain} · {formatArchivedDate(workspace.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreWorkspace(workspace)}
                          >
                            {busyKey === `ws:${workspace.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            )}
                            Restore
                          </Button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void handleRequestDeleteWorkspace(workspace)
                            }
                            aria-label={`Delete ${workspace.title} permanently`}
                            title="Delete permanently"
                            className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:opacity-50 shell:h-8 shell:w-8 shell:min-h-0 shell:min-w-0"
                          >
                            {busyKey === `ws-prep:${workspace.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            ) : (
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {showCurricula && filteredCurricula.length > 0 && (
                <section aria-label="Archived curriculum maps">
                  <h3 className="mb-1 flex items-baseline gap-2 text-[12px] font-medium text-ink-3">
                    <span>Curriculum maps</span>
                    <span className="font-mono tabular-nums">{filteredCurricula.length}</span>
                  </h3>
                  <div className="divide-y divide-hairline border-t border-hairline">
                    {filteredCurricula.map((tree) => (
                      <div
                        key={tree.id}
                        className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-[var(--color-hover)]/40"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <GitBranch className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-medium text-ink-1">
                              {tree.title}
                            </p>
                            <p className="truncate text-[12px] text-ink-3">
                              {formatArchivedDate(tree.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreCurriculum(tree)}
                          >
                            {busyKey === `tree:${tree.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            )}
                            Restore
                          </Button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              setDeleteTarget({ kind: "curriculum", tree })
                            }
                            aria-label={`Delete ${tree.title} permanently`}
                            title="Delete permanently"
                            className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:opacity-50 shell:h-8 shell:w-8 shell:min-h-0 shell:min-w-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {showConcepts && filteredConcepts.length > 0 && (
                <section aria-label="Archived concepts">
                  <h3 className="mb-1 flex items-baseline gap-2 text-[12px] font-medium text-ink-3">
                    <span>Concepts</span>
                    <span className="font-mono tabular-nums">{filteredConcepts.length}</span>
                  </h3>
                  <div className="divide-y divide-hairline border-t border-hairline">
                    {filteredConcepts.map((item) => (
                      <div
                        key={item.node.id}
                        className="flex items-center justify-between gap-3 py-3 transition-colors hover:bg-[var(--color-hover)]/40"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <BookOpen className="h-4 w-4 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="truncate text-[14px] font-medium text-ink-1">
                              {item.node.title}
                            </p>
                            <p className="truncate text-[12px] text-ink-3">
                              {item.workspaceTitle} · {formatArchivedDate(item.node.archived_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyKey !== null}
                            onClick={() => void handleRestoreConcept(item)}
                          >
                            {busyKey === `concept:${item.node.id}` ? (
                              <LoaderCircle className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            ) : (
                              <RotateCcw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                            )}
                            Restore
                          </Button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() =>
                              setDeleteTarget({ kind: "concept", item })
                            }
                            aria-label={`Delete ${item.node.title} permanently`}
                            title="Delete permanently"
                            className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger disabled:opacity-50 shell:h-8 shell:w-8 shell:min-h-0 shell:min-w-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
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


