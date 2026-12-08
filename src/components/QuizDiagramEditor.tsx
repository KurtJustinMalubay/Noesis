import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Expand, Shrink, ZoomIn, ZoomOut } from "lucide-react";
import type { AppTheme } from "../ai/keyStore";
import { renderMermaidDiagram } from "./ui/mermaidRenderer";
import { QuizDiagramDrawioEditor } from "./QuizDiagramDrawioEditor";
import {
  createEmptyQuizDiagramAnswer,
  parseQuizDiagramAnswer,
  serializeQuizDiagramAnswer,
  type QuizDiagramAnswer,
} from "../utils/quizDiagramAnswer";
import { applyMermaidEditorKey } from "../utils/mermaid";
import { createDrawioXmlFromSemantics } from "../utils/drawioDiagram";
import { parseExcalidrawScene } from "../utils/excalidrawScene";
import { useDrawioRuntimeStore } from "../plugins/drawioRuntimeStore";

interface QuizDiagramEditorProps {
  value: string;
  theme: AppTheme;
  disabled: boolean;
  drawioEnabled: boolean;
  drawioBaseUrl: string;
  isQuestionPromptOpen: boolean;
  onToggleQuestionPrompt: () => void;
  onChange: (answer: string) => void;
}

const MERMAID_STARTER_SOURCE = `stateDiagram-v2
  [*] --> q0
  q0 --> q1: a`;

function createStarterDiagramAnswer(): QuizDiagramAnswer {
  return {
    ...createEmptyQuizDiagramAnswer(),
    mermaidSource: MERMAID_STARTER_SOURCE,
  };
}

function clampMermaidZoom(value: number): number {
  return Math.min(2, Math.max(0.5, Number(value.toFixed(2))));
}

function MermaidPreview({ code, theme }: { code: string; theme: AppTheme }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const previewRef = useRef<HTMLDivElement>(null);
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);

  useEffect(() => {
    const preview = previewRef.current;
    if (!preview) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom((current) =>
        clampMermaidZoom(current * Math.exp(-event.deltaY * 0.008))
      );
    };
    preview.addEventListener("wheel", handleWheel, { passive: false });
    return () => preview.removeEventListener("wheel", handleWheel);
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const points = touchPointsRef.current;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
    if (points.size !== 2) return;

    const [first, second] = Array.from(points.values());
    pinchStartRef.current = {
      distance: Math.max(
        1,
        Math.hypot(second.x - first.x, second.y - first.y)
      ),
      zoom,
    };
  };
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    const points = touchPointsRef.current;
    if (!points.has(event.pointerId)) return;
    points.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pinchStart = pinchStartRef.current;
    if (points.size < 2 || !pinchStart) return;

    const [first, second] = Array.from(points.values());
    const distance = Math.max(
      1,
      Math.hypot(second.x - first.x, second.y - first.y)
    );
    setZoom(
      clampMermaidZoom(pinchStart.zoom * (distance / pinchStart.distance))
    );
  };
  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "touch") return;
    touchPointsRef.current.delete(event.pointerId);
    if (touchPointsRef.current.size < 2) pinchStartRef.current = null;
  };

  useEffect(() => {
    let active = true;
    setSvg(null);
    setError(null);
    if (!code.trim()) return;

    const timer = window.setTimeout(() => {
      void renderMermaidDiagram(
        code,
        `quiz-answer-${crypto.randomUUID().replace(/-/g, "")}`
      )
        .then((rendered) => {
          if (active) setSvg(rendered);
        })
        .catch((renderError: unknown) => {
          if (active) {
            setError(
              renderError instanceof Error
                ? renderError.message
                : String(renderError)
            );
          }
        });
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [code, theme]);

  if (!code.trim()) {
    return (
      <div className="grid min-h-40 flex-1 place-items-center rounded-lg border border-dashed border-[var(--color-border)] p-4 text-center text-xs text-[var(--color-muted)]">
        Enter Mermaid syntax to preview your diagram.
      </div>
    );
  }

  return (
    <div className="flex min-h-40 flex-1 flex-col gap-2 text-xs font-semibold text-[var(--color-ink)]">
      <div className="flex h-7 items-center justify-between">
        <span>Live preview</span>
        <div
          role="group"
          aria-label="Mermaid preview zoom"
          className="flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() =>
              setZoom((current) =>
                clampMermaidZoom(current - 0.1)
              )
            }
            disabled={zoom <= 0.5}
            className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] disabled:opacity-40"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-w-10 rounded-md px-1 py-1 text-center text-[10px] font-medium text-[var(--color-muted)] transition hover:bg-[var(--color-hover)]"
            title="Reset zoom"
            aria-label={`Reset preview zoom, currently ${Math.round(zoom * 100)} percent`}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() =>
              setZoom((current) =>
                clampMermaidZoom(current + 0.1)
              )
            }
            disabled={zoom >= 2}
            className="grid h-7 w-7 place-items-center rounded-md text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] disabled:opacity-40"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={previewRef}
        className="min-h-40 flex-1 overflow-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        style={{ touchAction: "pan-x pan-y" }}
      >
        {svg ? (
          <div
            className="mx-auto w-fit max-w-full [&_svg]:max-w-full"
            style={{ zoom }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : error ? (
          <div role="alert" className="text-xs text-[var(--color-warning)]">
            <p className="font-semibold">Diagram syntax needs attention.</p>
            <p className="mt-1 whitespace-pre-wrap">{error}</p>
          </div>
        ) : (
          <p className="text-xs text-[var(--color-muted)]">Rendering preview…</p>
        )}
      </div>
    </div>
  );
}

export function QuizDiagramEditor({
  value,
  theme,
  disabled,
  drawioEnabled,
  drawioBaseUrl,
  isQuestionPromptOpen,
  onToggleQuestionPrompt,
  onChange,
}: QuizDiagramEditorProps) {
  const mermaidTextareaRef = useRef<HTMLTextAreaElement>(null);
  const runtimeStatus = useDrawioRuntimeStore((state) => state.status);
  const runtimeError = useDrawioRuntimeStore((state) => state.error);
  const isCheckingRuntime = useDrawioRuntimeStore(
    (state) => state.isChecking
  );
  const refreshRuntimeStatus = useDrawioRuntimeStore(
    (state) => state.refreshStatus
  );
  const [mermaidScrollTop, setMermaidScrollTop] = useState(0);
  const [answer, setAnswer] = useState(() => {
    const parsed = parseQuizDiagramAnswer(value);
    return (
      parsed ??
      (value ? createEmptyQuizDiagramAnswer() : createStarterDiagramAnswer())
    );
  });
  const [isReplacingLegacyAnswer, setIsReplacingLegacyAnswer] = useState(
    () => !value || parseQuizDiagramAnswer(value) !== null
  );
  const [hasChanged, setHasChanged] = useState(false);
  const lastEmittedAnswer = useRef(value);

  useEffect(() => {
    if (answer.mode === "mermaid") setMermaidScrollTop(0);
  }, [answer.mode]);

  useEffect(() => {
    if (value === lastEmittedAnswer.current) return;
    lastEmittedAnswer.current = value;
    setMermaidScrollTop(0);
    const parsed = parseQuizDiagramAnswer(value);
    setAnswer(
      parsed ??
        (value ? createEmptyQuizDiagramAnswer() : createStarterDiagramAnswer())
    );
    setIsReplacingLegacyAnswer(!value || parsed !== null);
    setHasChanged(false);
  }, [value]);

  useEffect(() => {
    if (!hasChanged) return;
    const serialized = serializeQuizDiagramAnswer(answer);
    if (serialized === lastEmittedAnswer.current) return;
    lastEmittedAnswer.current = serialized;
    onChange(serialized);
  }, [answer, hasChanged, onChange]);

  const updateAnswer = (next: QuizDiagramAnswer) => {
    setAnswer(next);
    setHasChanged(true);
  };

  const isLegacyExcalidraw = Boolean(parseExcalidrawScene(value));
  const isVisualMode = answer.mode === "drawio" || answer.mode === "canvas";
  const canUseDrawio = drawioEnabled && runtimeStatus?.installed === true;
  const drawioXml =
    answer.drawioXml ||
    createDrawioXmlFromSemantics(answer.nodes, answer.edges);

  useEffect(() => {
    if (
      drawioEnabled &&
      !runtimeStatus &&
      !isCheckingRuntime &&
      !runtimeError
    ) {
      void refreshRuntimeStatus();
    }
  }, [
    drawioEnabled,
    isCheckingRuntime,
    refreshRuntimeStatus,
    runtimeError,
    runtimeStatus,
  ]);

  if (!isReplacingLegacyAnswer) {
    return (
      <div className="flex min-h-[320px] flex-1 flex-col items-start justify-center gap-3 rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-5">
        <p className="text-sm font-semibold text-[var(--color-ink)]">
          {isLegacyExcalidraw
            ? "This saved answer uses the previous Excalidraw format."
            : "This saved diagram answer could not be opened."}
        </p>
        <p className="text-xs leading-5 text-[var(--color-muted)]">
          The saved answer is preserved. Starting a new diagram replaces it with
          Mermaid or Draw.io.
        </p>
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            setAnswer(createStarterDiagramAnswer());
            setIsReplacingLegacyAnswer(true);
            setHasChanged(true);
          }}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-hover)] disabled:opacity-50"
        >
          Start a new diagram
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 motion-safe:animate-diagram-mode-enter">
      <div
        role="group"
        aria-label="Diagram answer editor"
        className="flex w-fit items-center gap-1"
      >
        <button
          type="button"
          aria-pressed={answer.mode === "mermaid"}
          disabled={disabled}
          onClick={() => updateAnswer({ ...answer, mode: "mermaid" })}
          className={`inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50 ${
            answer.mode === "mermaid"
              ? "bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)]"
              : "text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
          }`}
        >
          Mermaid
        </button>
        <button
          type="button"
          aria-pressed={isVisualMode}
          disabled={disabled || !canUseDrawio}
          title={
            canUseDrawio
              ? "Use the offline Draw.io visual editor"
              : "Download and enable Draw.io in Settings > Plugins"
          }
          onClick={() =>
            updateAnswer({
              ...answer,
              version: 2,
              mode: "drawio",
            })
          }
          className={`inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50 ${
            isVisualMode
              ? "bg-[var(--color-accent-button)] text-[var(--color-accent-foreground)]"
              : "text-[var(--color-muted)] hover:bg-[var(--color-hover)]"
          }`}
        >
          Draw.io
        </button>
        <button
          type="button"
          onClick={onToggleQuestionPrompt}
          aria-expanded={isQuestionPromptOpen}
          aria-controls="quiz-question-details"
          aria-label={
            isQuestionPromptOpen
              ? "Hide question details"
              : "Show question details"
          }
          title={
            isQuestionPromptOpen
              ? "Hide question details"
              : "Show question details"
          }
          className="grid h-8 w-8 place-items-center rounded-lg text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
        >
          {isQuestionPromptOpen ? (
            <Expand className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Shrink className="h-4 w-4" aria-hidden="true" />
          )}
        </button>
      </div>

      {answer.mode === "mermaid" ? (
        <div className="grid min-h-0 flex-1 gap-3 motion-safe:animate-diagram-mode-enter xl:grid-cols-2">
          <label className="flex min-h-40 flex-col gap-2 text-xs font-semibold text-[var(--color-ink)]">
            <span className="flex h-7 items-center">Mermaid source</span>
            <div className="flex min-h-40 flex-1 resize-y overflow-hidden">
              <div
                aria-hidden="true"
                className="shrink-0 overflow-hidden rounded-l-lg border border-r-0 border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2 py-3 text-right font-mono text-xs leading-5 text-[var(--color-muted)]"
              >
                <pre
                  className="m-0 whitespace-pre"
                  style={{ transform: `translateY(-${mermaidScrollTop}px)` }}
                >
                  {Array.from(
                    {
                      length:
                        1 + (answer.mermaidSource.match(/\n/g)?.length ?? 0),
                    },
                    (_, index) => index + 1
                  ).join("\n")}
                </pre>
              </div>
              <div className="min-h-40 min-w-0 flex-1 overflow-hidden rounded-r-lg border border-[var(--color-border)] bg-[var(--color-panel)] focus-within:border-[var(--color-accent)] focus-within:outline focus-within:outline-2 focus-within:outline-[var(--color-accent)]">
                <textarea
                  ref={mermaidTextareaRef}
                  value={answer.mermaidSource}
                  onScroll={(event) =>
                    setMermaidScrollTop(event.currentTarget.scrollTop)
                  }
                  onChange={(event) =>
                    updateAnswer({ ...answer, mermaidSource: event.target.value })
                  }
                  onKeyDown={(event) => {
                    if (
                      event.nativeEvent.isComposing ||
                      event.altKey ||
                      event.ctrlKey ||
                      event.metaKey
                    ) {
                      return;
                    }
                    const edit = applyMermaidEditorKey(
                      answer.mermaidSource,
                      event.currentTarget.selectionStart,
                      event.currentTarget.selectionEnd,
                      event.key,
                      event.shiftKey
                    );
                    if (!edit) return;
                    event.preventDefault();
                    if (edit.source === answer.mermaidSource) return;
                    updateAnswer({ ...answer, mermaidSource: edit.source });
                    requestAnimationFrame(() => {
                      mermaidTextareaRef.current?.setSelectionRange(
                        edit.selectionStart,
                        edit.selectionEnd
                      );
                    });
                  }}
                  disabled={disabled}
                  wrap="off"
                  spellCheck={false}
                  aria-label="Mermaid source"
                  className="h-full min-h-40 w-full resize-none overflow-auto bg-transparent p-3 pl-2 font-mono text-xs leading-5 text-[var(--color-ink)] outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </label>
          <MermaidPreview code={answer.mermaidSource} theme={theme} />
        </div>
      ) : !canUseDrawio ? (
        <div className="flex min-h-40 flex-1 flex-col items-start justify-center gap-2 text-sm motion-safe:animate-diagram-mode-enter">
          <div>
            <p className="text-sm font-semibold text-[var(--color-ink)]">
              {isCheckingRuntime
                ? "Checking Draw.io editor…"
                : !drawioEnabled
                  ? "Draw.io plugin is disabled"
                  : runtimeError
                    ? "Could not check the Draw.io editor"
                    : "Draw.io editor is not downloaded"}
            </p>
            <p className="mt-1 text-xs leading-5 text-[var(--color-muted)]">
              {isVisualMode
                ? "Your saved visual diagram is preserved. Download the editor and enable its plugin in Settings > Plugins to keep editing it."
                : "Download the full editor and enable its plugin in Settings > Plugins to use visual diagrams in quizzes."}
            </p>
            {runtimeError && (
              <p role="alert" className="mt-2 text-xs text-[var(--color-warning)]">
                {runtimeError}
              </p>
            )}
          </div>
          {runtimeError && (
            <button
              type="button"
              onClick={() => void refreshRuntimeStatus()}
              className="rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]"
            >
              Retry
            </button>
          )}
          {isVisualMode && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => updateAnswer({ ...answer, mode: "mermaid" })}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-panel)] px-3 py-2 text-xs font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)] disabled:opacity-50"
            >
              Switch to Mermaid
            </button>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col motion-safe:animate-diagram-mode-enter">
          <QuizDiagramDrawioEditor
            xml={drawioXml}
            theme={theme}
            disabled={disabled}
            runtimeBaseUrl={drawioBaseUrl}
            onChange={(nextXml, nodes, edges) =>
              updateAnswer({
                ...answer,
                version: 2,
                mode: "drawio",
                canvasXml: "",
                drawioXml: nextXml,
                nodes,
                edges,
              })
            }
          />
        </div>
      )}
    </div>
  );
}
