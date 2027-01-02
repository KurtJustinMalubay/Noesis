import { useEffect, useRef, useState, type FormEvent } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { BookOpen, FileUp, X } from "lucide-react";
import {
  CURRICULUM_SAVING_PHASE,
  type CurriculumProgress,
  type CurriculumSourceDocument,
} from "../../../ai/curriculumService";
import { hasConfiguredApiKey } from "../../../ai/keyStore";
import { Button } from "../../../shared/ui/Button";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { toUserErrorMessage } from "../../../utils/errors";
import { ingestLocalFilePath } from "../../../vault/ingestService";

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
  onOpenAiSettings?: () => void;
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
  onOpenAiSettings,
  onToast,
  guideHint,
}: NewWorkspaceModalProps) {
  const [hasAiKey] = useState(hasConfiguredApiKey);
  const [creationMode, setCreationMode] = useState<"manual" | "ai">(() =>
    initialTopic.trim() && hasConfiguredApiKey() ? "ai" : "manual"
  );
  const [workspaceTitle, setWorkspaceTitle] = useState("");
  const [rootDomain, setRootDomain] = useState("");
  const [topic, setTopic] = useState(initialTopic);
  const [sourceDocument, setSourceDocument] =
    useState<CurriculumSourceDocument | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  const handleClose = () => {
    if (isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE) return;
    if (isGenerating) onCancel();
    onClose();
  };

  const handleCloseRef = useRef(handleClose);
  handleCloseRef.current = handleClose;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogRef.current?.closest("[inert]")) return;
      if (event.key === "Escape") {
        event.preventDefault();
        handleCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const focusTargets = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter(
        (target) =>
          target.getClientRects().length > 0 &&
          window.getComputedStyle(target).visibility !== "hidden"
      );
      if (focusTargets.length === 0) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const activeIndex = focusTargets.findIndex(
        (target) => target === document.activeElement
      );
      if (
        activeIndex < 0 ||
        (event.shiftKey && activeIndex <= 0) ||
        (!event.shiftKey && activeIndex === focusTargets.length - 1)
      ) {
        event.preventDefault();
        focusTargets[event.shiftKey ? focusTargets.length - 1 : 0]?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, []);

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
        throw new Error(
          `No readable text was found in "${result.document.file_name}".`
        );
      }
      setSourceDocument({
        name: result.document.file_name,
        text: result.extractedText,
      });
      await onRefreshDocuments();
      onToast(
        `Added "${result.document.file_name}" for study space generation.`
      );
    } catch (err) {
      onToast(toUserErrorMessage(err, "Couldn't add document."));
    } finally {
      setIsImporting(false);
    }
  };

  const isSubmitDisabled =
    isGenerating ||
    isImporting ||
    (creationMode === "manual"
      ? !workspaceTitle.trim()
      : !topic.trim() && !sourceDocument);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-study-space-title"
      tabIndex={-1}
      className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-sheet border border-hairline bg-overlay text-ink-1 shadow-overlay outline-none shell:rounded-modal"
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-3.5 shell:py-4">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen
            className="h-4 w-4 shrink-0 text-ink-3"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
          <h2
            id="create-study-space-title"
            className="truncate font-serif text-[20px] font-medium tracking-[-0.015em] text-ink-1"
          >
            New study space
          </h2>
        </div>
        <Button
          variant="ghost"
          size="icon"
          disabled={isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE}
          onClick={handleClose}
          aria-label="Close new study space dialog"
        >
          <X
            className="h-4 w-4"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        </Button>
      </header>

      <form
        onSubmit={(event) => void handleSubmit(event)}
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {guideHint && (
            <div className="rounded-card border border-hairline bg-well px-3 py-2 text-[13px] leading-5 text-ink-2">
              <span className="font-medium text-accent">Guide: </span>
              {guideHint}
            </div>
          )}

          <div
            className="grid grid-cols-2 gap-0.5 rounded-control border border-hairline bg-well p-0.5"
            role="group"
            aria-label="Study space creation method"
          >
            <button
              type="button"
              aria-pressed={creationMode === "manual"}
              disabled={isGenerating || isImporting}
              onClick={() => setCreationMode("manual")}
              className={`min-h-10 rounded-control px-3 py-1.5 text-[13px] font-medium transition-colors shell:min-h-8 ${
                creationMode === "manual"
                  ? "border border-hairline bg-raised text-ink-1"
                  : "border border-transparent text-ink-3 hover:text-ink-1"
              }`}
            >
              Manual
            </button>
            <button
              type="button"
              aria-pressed={creationMode === "ai"}
              disabled={isGenerating || isImporting}
              onClick={() => setCreationMode("ai")}
              className={`min-h-10 rounded-control px-3 py-1.5 text-[13px] font-medium transition-colors shell:min-h-8 ${
                creationMode === "ai"
                  ? "border border-hairline bg-raised text-ink-1"
                  : "border border-transparent text-ink-3 hover:text-ink-1"
              }`}
            >
              AI draft
            </button>
          </div>

          {isGenerating && (
            <GenerationStatus
              label={progress?.phase ?? "Creating study space…"}
              detail={
                progress?.nodeTitles.length ? (
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {progress.nodeTitles.map((title) => (
                      <span
                        key={title}
                        className="inline-flex items-center gap-1.5 text-[12px] text-ink-2"
                      >
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />
                        <span>{title}</span>
                      </span>
                    ))}
                  </div>
                ) : undefined
              }
              stop={
                progress?.phase !== CURRICULUM_SAVING_PHASE ? (
                  <Button variant="secondary" size="sm" onClick={onCancel}>
                    <X
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    Stop
                  </Button>
                ) : undefined
              }
            />
          )}

          {creationMode === "manual" ? (
            <div className="space-y-3.5">
              <label className="block text-[13px] font-medium text-ink-1">
                Study space name
                <input
                  autoFocus
                  value={workspaceTitle}
                  onChange={(event) => setWorkspaceTitle(event.target.value)}
                  maxLength={120}
                  required
                  placeholder="e.g. Introduction to Architecture"
                  className="mt-1.5 w-full rounded-control border border-hairline bg-well px-3 py-2.5 text-[14px] font-normal text-ink-1 placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </label>
              <label className="block text-[13px] font-medium text-ink-1">
                Subject{" "}
                <span className="font-normal text-ink-3">(optional)</span>
                <input
                  value={rootDomain}
                  onChange={(event) => setRootDomain(event.target.value)}
                  maxLength={120}
                  placeholder="e.g. Architecture"
                  className="mt-1.5 w-full rounded-control border border-hairline bg-well px-3 py-2.5 text-[14px] font-normal text-ink-1 placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3.5">
              {!hasAiKey && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-well px-3 py-2.5 text-[12px] text-ink-2">
                  <span className="min-w-0 flex-1 leading-5">
                    No AI provider key is configured yet. Add one in Settings → AI or create a space manually.
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {onOpenAiSettings && (
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={onOpenAiSettings}
                      >
                        Configure AI in Settings
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setCreationMode("manual")}
                    >
                      Switch to manual
                    </Button>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="new-workspace-ai-topic"
                  className="block text-[13px] font-medium text-ink-1"
                >
                  Topic or learning goal
                </label>
                <textarea
                  id="new-workspace-ai-topic"
                  autoFocus
                  rows={3}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="What do you want to learn?"
                  className="mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2.5 text-[14px] text-ink-1 placeholder:text-ink-3 focus:border-[var(--color-accent)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={isGenerating || isImporting}
                    onClick={() => void handlePickSource()}
                  >
                    <FileUp
                      className="h-3.5 w-3.5"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    {isImporting ? "Adding document…" : "Add source document"}
                  </Button>
                  {sourceDocument && (
                    <div className="flex min-w-0 items-center justify-end gap-2 text-[12px] text-ink-2">
                      <span className="min-w-0 truncate">Using {sourceDocument.name}</span>
                      <button
                        type="button"
                        onClick={() => setSourceDocument(null)}
                        className="shrink-0 font-medium text-accent hover:underline"
                        aria-label={`Remove ${sourceDocument.name}`}
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>
                <p className="text-[12px] text-ink-3">
                  Single PDF, Markdown, or TXT file.
                </p>
              </div>
            </div>
          )}
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline bg-overlay px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shell:py-3.5">
          <Button
            variant="ghost"
            disabled={isGenerating && progress?.phase === CURRICULUM_SAVING_PHASE}
            onClick={handleClose}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isSubmitDisabled}
          >
            {isGenerating ? (
              <>
                <span className="shell:hidden">Generating…</span>
                <span className="hidden shell:inline">Generating study space…</span>
              </>
            ) : creationMode === "manual" ? (
              "Create study space"
            ) : (
              "Generate study space"
            )}
          </Button>
        </footer>
      </form>
    </div>
  );
}
