import { useEffect, useRef, useState } from "react";
import { APP_THEME_OPTIONS, type AppTheme } from "../ai/keyStore";
import type {
  QuizDiagramEdge,
  QuizDiagramNode,
} from "../utils/quizDiagramAnswer";
import { getDrawioSemantics } from "../utils/drawioDiagram";

interface DrawioMessage {
  action?: string;
  event?: string;
  error?: string;
  xml?: string;
}

interface QuizDiagramDrawioEditorProps {
  xml: string;
  theme: AppTheme;
  disabled: boolean;
  runtimeBaseUrl: string;
  onChange: (
    xml: string,
    nodes: QuizDiagramNode[],
    edges: QuizDiagramEdge[]
  ) => void;
}

function parseMessage(data: unknown): DrawioMessage | null {
  if (typeof data !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(data);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    return parsed as DrawioMessage;
  } catch {
    return null;
  }
}

export function QuizDiagramDrawioEditor({
  xml,
  theme,
  disabled,
  runtimeBaseUrl,
  onChange,
}: QuizDiagramDrawioEditorProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const xmlRef = useRef(xml);
  const lastEmittedXmlRef = useRef("");
  const isReadyRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const disabledRef = useRef(disabled);
  const isDarkRef = useRef(false);
  const [isLoading, setIsLoading] = useState(true);
  const [editorError, setEditorError] = useState<string | null>(null);
  const isDark = APP_THEME_OPTIONS.find((option) => option.id === theme)?.mode ===
    "dark";

  useEffect(() => {
    xmlRef.current = xml;
  }, [xml]);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  useEffect(() => {
    disabledRef.current = disabled;
    isDarkRef.current = isDark;
  }, [disabled, isDark]);

  const sendLoad = (readOnly: boolean) => {
    const frame = iframeRef.current;
    const target = frame?.contentWindow;
    if (!frame || !target) return;
    const targetOrigin = new URL(frame.src).origin;
    target.postMessage(
      JSON.stringify({
        action: "load",
        xml: xmlRef.current,
        autosave: readOnly ? 0 : 1,
        readOnly,
        noSaveBtn: 1,
        noExitBtn: 1,
        suppressNewWindows: true,
        dark: isDarkRef.current,
        title: "Quiz diagram",
      }),
      targetOrigin
    );
    lastEmittedXmlRef.current = xmlRef.current;
  };

  useEffect(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    let active = true;
    const timeout = window.setTimeout(() => {
      if (active && !isReadyRef.current) {
        setEditorError(
          "The offline Draw.io editor did not finish loading. Check that the Draw.io plugin runtime is included."
        );
        setIsLoading(false);
      }
    }, 30000);
    let latestSemanticsRequest = 0;

    const handleMessage = (event: MessageEvent<unknown>) => {
      if (event.source !== frame.contentWindow) return;
      if (event.origin !== new URL(frame.src).origin) return;

      const message = parseMessage(event.data);
      if (!message) return;
      if (message.event === "init") {
        isReadyRef.current = true;
        window.clearTimeout(timeout);
        setIsLoading(false);
        setEditorError(null);
        sendLoad(disabledRef.current);
        return;
      }
      if (message.event === "load" && message.error) {
        setEditorError(`Draw.io could not open this diagram: ${message.error}`);
        return;
      }
      const messageXml = message.xml;
      if (
        (message.event === "autosave" || message.event === "save") &&
        typeof messageXml === "string" &&
        messageXml !== lastEmittedXmlRef.current
      ) {
        const requestId = ++latestSemanticsRequest;
        void getDrawioSemantics(messageXml)
          .then((semantics) => {
            if (!active || requestId !== latestSemanticsRequest) return;
            lastEmittedXmlRef.current = messageXml;
            xmlRef.current = messageXml;
            setEditorError(null);
            onChangeRef.current(messageXml, semantics.nodes, semantics.edges);
          })
          .catch((error: unknown) => {
            if (!active || requestId !== latestSemanticsRequest) return;
            setEditorError(
              error instanceof Error
                ? error.message
                : `Draw.io diagram could not be saved: ${String(error)}`
            );
          });
      }
    };

    window.addEventListener("message", handleMessage);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      window.removeEventListener("message", handleMessage);
      isReadyRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isReadyRef.current || xml === lastEmittedXmlRef.current) return;
    xmlRef.current = xml;
    sendLoad(disabledRef.current);
  }, [xml]);

  useEffect(() => {
    if (!isReadyRef.current) return;
    sendLoad(disabled);
  }, [disabled, isDark]);

  return (
    <div className="relative min-h-[360px] flex-1 overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-panel)]">
      <iframe
        ref={iframeRef}
        title="Offline Draw.io diagram editor"
        src={`${runtimeBaseUrl}/index.html?embed=1&proto=json&offline=1&libraries=1&pages=0&lang=en`}
        className="h-full min-h-0 w-full border-0"
        referrerPolicy="no-referrer"
      />
      {isLoading && !editorError && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute inset-0 grid place-items-center bg-[var(--color-panel)]/80 text-xs font-medium text-[var(--color-muted)]"
        >
          Loading the offline Draw.io editor…
        </div>
      )}
      {editorError && (
        <div
          role="alert"
          className="absolute inset-x-3 top-3 rounded-lg border border-[var(--color-warning)]/40 bg-[var(--color-warning-soft)] px-3 py-2 text-xs text-[var(--color-ink)]"
        >
          {editorError}
        </div>
      )}
    </div>
  );
}
