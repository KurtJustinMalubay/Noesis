import { useEffect, useState, type FormEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FileUp, Layers, X } from "lucide-react";
import { ingestLocalFilePath } from "../../../components/../vault/ingestService";
import {
  CURRICULUM_SAVING_PHASE,
  type CurriculumProgress,
  type CurriculumSourceDocument,
} from "../../../components/../ai/curriculumService";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";

export interface NewWorkspaceModalProps {
  isGenerating: boolean;
  progress: CurriculumProgress | null;
  onCancel: () => void;
  onClose: () => void;
  onCreateWorkspace: (title: string, rootDomain?: string) => Promise<void>;
  onGenerate: (
    topic: string,
    sourceDocument?: CurriculumSourceDocument
  ) => Promise<void>;
  initialTopic: string;
  onRefreshDocuments: () => Promise<void>;
  onToast: (msg: string) => void;
  guideHint?: string | null;
}

export function NewWorkspaceModal({
  isGenerating,
  progress,
  onCancel,
  onClose,
  onCreateWorkspace,
  onGenerate,
  initialTopic,
  onRefreshDocuments,
  onToast,
  guideHint,
}: NewWorkspaceModalProps) {
  const [creationMode, setCreationMode] = useState<"manual" | "ai">("ai");
  const [workspaceTitle, setWorkspaceTitle] = useState("");
  const [rootDomain, setRootDomain] = useState("");
  const [topic, setTopic] = useState(initialTopic);
  const [sourceDocument, setSourceDocument] =
    useState<CurriculumSourceDocument | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  const handleClose = () => {
    if (isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE) return;
    if (isGenerating) onCancel();
    onClose();
  };

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      handleClose();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isGenerating, progress?.phase]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isGenerating || isImporting) return;
    try {
      if (creationMode === "manual") {
        await onCreateWorkspace(workspaceTitle, rootDomain);
        return;
      }
      if (!topic.trim() && !sourceDocument) return;
      const goal =
        topic.trim() ||
        `Create a study space based on ${sourceDocument?.name ?? "the uploaded document"}`;
      await onGenerate(goal, sourceDocument ?? undefined);
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't create study space."));
    }
  };

  const handlePickSource = async () => {
    setIsImporting(true);
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "Documents", extensions: ["pdf", "md", "txt"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      const result = await ingestLocalFilePath(selected, null, true);
      if (!result.extractedText) {
        throw new Error(`No readable text was found in "${result.document.file_name}".`);
      }
      setSourceDocument({
        name: result.document.file_name,
        text: result.extractedText,
      });
      await onRefreshDocuments();
      onToast(`Added "${result.document.file_name}" for study space generation.`);
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't add document."));
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-study-space-title"
      className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] p-5 text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-bold text-[var(--color-ink)]">
          <Layers className="h-4 w-4 text-[var(--color-accent)]" />
          <span id="create-study-space-title">New study space</span>
        </div>
        <button
          type="button"
          disabled={isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE}
          onClick={handleClose}
          className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-40"
          aria-label="Close new study space dialog"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      {guideHint && (
        <div className="mt-3 rounded-xl border border-[var(--color-accent-soft)] bg-[var(--color-accent-soft)]/60 px-3 py-2 text-xs leading-5 text-[var(--color-ink)]">
          <span className="font-semibold text-[var(--color-accent)]">Guide: </span>
          {guideHint}
        </div>
      )}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        <div
          className="grid grid-cols-2 gap-1 rounded-xl bg-[var(--color-panel-subtle)] p-1"
          role="group"
          aria-label="Study space creation method"
        >
          <button
            type="button"
            aria-pressed={creationMode === "manual"}
            disabled={isGenerating || isImporting}
            onClick={() => setCreationMode("manual")}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              creationMode === "manual"
                ? "bg-[var(--color-panel)] text-[var(--color-accent)] shadow-sm"
                : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            Manual
          </button>
          <button
            type="button"
            aria-pressed={creationMode === "ai"}
            disabled={isGenerating || isImporting}
            onClick={() => setCreationMode("ai")}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
              creationMode === "ai"
                ? "bg-[var(--color-panel)] text-[var(--color-accent)] shadow-sm"
                : "text-[var(--color-muted)] hover:text-[var(--color-ink)]"
            }`}
          >
            AI draft
          </button>
        </div>
        {isGenerating && (
          <GenerationStatus
            label={progress?.phase ?? "Creating study spaceâ€¦"}
            detail={
              progress?.nodeTitles.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {progress.nodeTitles.map((title) => (
                    <span
                      key={title}
                      className="rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-1 text-[10px] text-[var(--color-muted)]"
                    >
                      {title}
                    </span>
                  ))}
                </div>
              ) : undefined
            }
            stop={
              progress?.phase !== CURRICULUM_SAVING_PHASE ? (
                <button
                  type="button"
                  onClick={onCancel}
                  className="flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
                >
                  <X className="h-3 w-3" />
                  Stop
                </button>
              ) : undefined
            }
          />
        )}
        {creationMode === "manual" ? (
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-[var(--color-ink)]">
              Study space name
              <input
                autoFocus
                value={workspaceTitle}
                onChange={(event) => setWorkspaceTitle(event.target.value)}
                maxLength={120}
                required
                placeholder="e.g. Introduction to Architecture"
                className="mt-1.5 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] p-3 text-sm font-normal text-[var(--color-ink)] placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]"
              />
            </label>
            <label className="block text-xs font-semibold text-[var(--color-ink)]">
              Subject{" "}
              <span className="font-normal text-[var(--color-muted)]">
                (optional)
              </span>
              <input
                value={rootDomain}
                onChange={(event) => setRootDomain(event.target.value)}
                maxLength={120}
                placeholder="e.g. Architecture"
                className="mt-1.5 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] p-3 text-sm font-normal text-[var(--color-ink)] placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]"
              />
            </label>
          </div>
        ) : (
          <>
            <textarea
              rows={3}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="What do you want to learn?"
              className="w-full select-text rounded-xl border border-[var(--color-border)] bg-[var(--color-canvas)] p-3 text-sm text-[var(--color-ink)] placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:outline-none focus:ring-2 focus:ring-[var(--color-accent-soft)]"
            />
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={isGenerating || isImporting}
                  onClick={() => void handlePickSource()}
                  className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] disabled:opacity-50"
                >
                  <FileUp className="h-4 w-4" />
                  {isImporting
                    ? "Adding documentâ€¦"
                    : "Add documents"}
                </button>
                {sourceDocument && (
                  <div className="truncate text-right text-xs text-[var(--color-muted)]">
                    Using {sourceDocument.name}
                    <button
                      type="button"
                      onClick={() => setSourceDocument(null)}
                      className="ml-2 font-semibold text-[var(--color-accent)] hover:underline"
                      aria-label={`Remove ${sourceDocument.name}`}
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
              <p className="text-[10px] text-[var(--color-muted)]">
                PDF, Markdown, or TXT files.
              </p>
            </div>
          </>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE}
            onClick={handleClose}
            className="rounded-lg px-4 py-2 text-xs font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={
              isGenerating ||
              isImporting ||
              (creationMode === "manual"
                ? !workspaceTitle.trim()
                : !topic.trim() && !sourceDocument)
            }
            className="flex items-center gap-2 rounded-lg bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-95 disabled:opacity-50"
          >
            {isGenerating
              ? "Generating study spaceâ€¦"
              : creationMode === "manual"
                ? "Create study space"
                : "Generate study space"}
          </button>
        </div>
      </form>
    </div>
  );
}

