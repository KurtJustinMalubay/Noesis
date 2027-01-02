import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Expand, Shrink, ZoomIn, ZoomOut } from "lucide-react";
import type { AppTheme } from "../../../ai/keyStore";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { renderMermaidDiagram } from "../../../shared/ui/mermaidRenderer";
import { QuizDiagramDrawioEditor } from "./QuizDiagramDrawioEditor";
import {
  createEmptyQuizDiagramAnswer,
  parseQuizDiagramAnswer,
  serializeQuizDiagramAnswer,
  type QuizDiagramAnswer,
} from "../../../utils/quizDiagramAnswer";
import { applyMermaidEditorKey } from "../../../utils/mermaid";
import { createDrawioXmlFromSemantics } from "../../../utils/drawioDiagram";
import { parseExcalidrawScene } from "../../../utils/excalidrawScene";
import { useDrawioRuntimeStore } from "../../../plugins/drawioRuntimeStore";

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
      <div className="grid min-h-40 flex-1 place-items-center rounded-control border border-dashed border-hairline p-4 text-center text-[12px] text-ink-3">
        Enter Mermaid syntax to preview your diagram.
      </div>
    );
  }

  return (
    <div className="flex min-h-40 flex-1 flex-col gap-2 text-[12px] font-medium text-ink-1">
      <div className="flex min-h-11 items-center justify-between shell:h-7 shell:min-h-0">
        <span>Live preview</span>
        <div
          role="group"
          aria-label="Mermaid preview zoom"
          className="flex items-center gap-1"
        >
          <button
            type="button"
            onClick={() => setZoom((current) => clampMermaidZoom(current - 0.1))}
            disabled={zoom <= 0.5}
            className="grid h-11 w-11 place-items-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-40 shell:h-7 shell:w-7"
            title="Zoom out"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="min-h-11 min-w-11 rounded-control px-1.5 py-1 text-center font-mono text-[11px] font-medium tabular-nums text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 shell:min-h-0 shell:min-w-10 shell:px-1"
            title="Reset zoom"
            aria-label={`Reset preview zoom, currently ${Math.round(zoom * 100)} percent`}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((current) => clampMermaidZoom(current + 0.1))}
            disabled={zoom >= 2}
            className="grid h-11 w-11 place-items-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-40 shell:h-7 shell:w-7"
            title="Zoom in"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={previewRef}
        className="min-h-40 flex-1 overflow-auto rounded-control border border-hairline bg-well p-3"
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
          <div role="alert" className="text-[12px] text-warning">
            <p className="font-medium">Diagram syntax needs attention.</p>
            <p className="mt-1 whitespace-pre-wrap">{error}</p>
          </div>
        ) : (
          <p className="text-[12px] text-ink-3">Rendering preview…</p>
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
  const isCheckingRuntime = useDrawioRuntimeStore((state) => state.isChecking);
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
    answer.drawioXml || createDrawioXmlFromSemantics(answer.nodes, answer.edges);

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
      <div className="flex min-h-[320px] flex-1 flex-col items-start justify-center gap-3 rounded-card border border-[color-mix(in_srgb,var(--color-warning)_40%,transparent)] bg-[var(--color-warning-soft)] p-5">
        <p className="text-[14px] font-medium text-ink-1">
          {isLegacyExcalidraw
            ? "This saved answer uses the previous Excalidraw format."
            : "Couldn't open this saved diagram."}
        </p>
        <p className="text-[12px] leading-5 text-ink-2">
          Your saved answer is preserved. Starting a new diagram replaces it with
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
          className="btn-tactile btn-tactile-secondary rounded-control px-3 py-2 text-[12px] font-medium disabled:opacity-50"
        >
          Start a new diagram
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 motion-safe:animate-diagram-mode-enter">
      <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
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
            className={`inline-flex h-8 items-center rounded-control px-3 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50 ${
              answer.mode === "mermaid"
                ? "bg-accent-btn text-accent-fg"
                : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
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
                ? "Use the offline Draw.io editor"
                : "Add Draw.io in Settings → Plugins"
            }
            onClick={() =>
              updateAnswer({
                ...answer,
                version: 2,
                mode: "drawio",
              })
            }
            className={`inline-flex h-8 items-center rounded-control px-3 text-[12px] font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] disabled:opacity-50 ${
              isVisualMode
                ? "bg-accent-btn text-accent-fg"
                : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
            }`}
          >
            Draw.io
          </button>
        </div>
        <button
          type="button"
          onClick={onToggleQuestionPrompt}
          aria-expanded={isQuestionPromptOpen}
          aria-controls="quiz-question-details"
          aria-label={
            isQuestionPromptOpen ? "Hide question details" : "Show question details"
          }
          title={
            isQuestionPromptOpen ? "Hide question details" : "Show question details"
          }
          className="grid h-8 w-8 place-items-center rounded-control text-ink-3 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)]"
        >
          {isQuestionPromptOpen ? (
            <Expand className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          ) : (
            <Shrink className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          )}
        </button>
      </div>

      {answer.mode === "mermaid" ? (
        <div className="grid min-h-0 flex-1 gap-3 motion-safe:animate-diagram-mode-enter xl:grid-cols-2">
          <label className="flex min-h-40 flex-col gap-2 text-[12px] font-medium text-ink-1">
            <span className="flex h-7 items-center">Mermaid source</span>
            <div className="flex min-h-40 flex-1 resize-y overflow-hidden rounded-control border border-hairline bg-canvas focus-within:border-[var(--color-accent)]">
              <div
                aria-hidden="true"
                className="shrink-0 overflow-hidden border-r border-hairline bg-well px-2 py-3 text-right font-mono text-[12px] leading-5 text-ink-3"
              >
                <pre
                  className="m-0 whitespace-pre"
                  style={{ transform: `translateY(-${mermaidScrollTop}px)` }}
                >
                  {Array.from(
                    {
                      length: 1 + (answer.mermaidSource.match(/\n/g)?.length ?? 0),
                    },
                    (_, index) => index + 1
                  ).join("\n")}
                </pre>
              </div>
              <div className="min-h-40 min-w-0 flex-1 overflow-hidden">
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
                  className="h-full min-h-40 w-full resize-none overflow-auto bg-transparent p-3 pl-2 font-mono text-[12px] leading-5 text-ink-1 outline-none disabled:opacity-60"
                />
              </div>
            </div>
          </label>
          <MermaidPreview code={answer.mermaidSource} theme={theme} />
        </div>
      ) : !canUseDrawio ? (
        <div className="flex min-h-40 flex-1 flex-col items-start justify-center gap-2 text-[14px] motion-safe:animate-diagram-mode-enter">
          <div>
            <p className="text-[14px] font-medium text-ink-1">
              {isCheckingRuntime
                ? "Checking Draw.io editor…"
                : !drawioEnabled
                  ? "Draw.io plugin is disabled"
                  : runtimeError
                    ? "Couldn't check the Draw.io editor"
                    : "Draw.io editor is not downloaded"}
            </p>
            <p className="mt-1 text-[12px] leading-5 text-ink-2">
              {isVisualMode
                ? "Your saved visual diagram is preserved. Download and enable Draw.io in Settings → Plugins to keep editing it."
                : "Download and enable Draw.io in Settings → Plugins to use visual diagrams in quizzes."}
            </p>
            {runtimeError && (
              <p role="alert" className="mt-2 text-[12px] text-warning">
                {runtimeError}
              </p>
            )}
          </div>
          {runtimeError && (
            <button
              type="button"
              onClick={() => void refreshRuntimeStatus()}
              className="btn-tactile btn-tactile-secondary rounded-control px-3 py-2 text-[12px] font-medium"
            >
              Retry
            </button>
          )}
          {isVisualMode && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => updateAnswer({ ...answer, mode: "mermaid" })}
              className="btn-tactile btn-tactile-secondary rounded-control px-3 py-2 text-[12px] font-medium disabled:opacity-50"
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
