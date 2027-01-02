import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useState,
  isValidElement,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type { AppTheme } from "../../ai/keyStore";
import type { QuizLanguage } from "../../types/domain";
import { useNoesisStore } from "../../store/useNoesisStore";
import { normalizeMathMarkdown } from "./normalizeMathMarkdown";
import { renderMermaidDiagram } from "./mermaidRenderer";
import type { LessonMedia } from "./LessonMediaViewer";

const ReadOnlyCodeEditor = lazy(() =>
  import("./CodeEditor").then((module) => ({
    default: module.CodeEditor,
  }))
);

const CODE_LANGUAGES: Record<string, QuizLanguage> = {
  c: "C",
  cpp: "C++",
  "c++": "C++",
  cxx: "C++",
  cs: "C#",
  csharp: "C#",
  py: "Python",
  python: "Python",
  python3: "Python",
  java: "Java",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TypeScript",
  rust: "Rust",
  rs: "Rust",
  sql: "SQL",
  go: "Go",
  golang: "Go",
};

const PLAIN_TEXT_LANGUAGES = new Set([
  "none",
  "nohighlight",
  "plain",
  "plaintext",
  "text",
  "txt",
]);

function getCodeLanguage(className?: string): {
  label: string;
  language: QuizLanguage | null;
} | null {
  const languageClass = className
    ?.split(/\s+/)
    .find((name) => name.startsWith("language-"));
  if (!languageClass) return null;

  const label = languageClass.slice("language-".length);
  const normalizedLabel = label.toLowerCase();
  return {
    label,
    language: PLAIN_TEXT_LANGUAGES.has(normalizedLabel)
      ? null
      : CODE_LANGUAGES[normalizedLabel] ?? "auto",
  };
}

function getTextContent(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(getTextContent).join("");
  }
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return getTextContent(node.props.children);
  }
  return "";
}

function findCodeElement(
  node: ReactNode
): { className?: string; children?: ReactNode } | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const codeElement = findCodeElement(child);
      if (codeElement) return codeElement;
    }
    return null;
  }
  if (!isValidElement<{ className?: string; children?: ReactNode }>(node)) {
    return null;
  }
  if (
    node.type === "code" ||
    node.props.className?.split(/\s+/).some((name) =>
      name.startsWith("language-")
    ) ||
    typeof node.props.children === "string"
  ) {
    return node.props;
  }
  return findCodeElement(node.props.children);
}

function containsMermaidBlock(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(containsMermaidBlock);
  if (!isValidElement<{ children?: ReactNode }>(node)) return false;
  return (
    node.type === MermaidBlock || containsMermaidBlock(node.props.children)
  );
}

function LessonCodeBlock({
  code,
  label,
  language,
  theme,
}: {
  code: string;
  label: string;
  language: QuizLanguage;
  theme: AppTheme;
}) {
  return (
    <div className="my-3 overflow-hidden rounded-card border border-hairline bg-well">
      <div className="border-b border-hairline px-3 py-1.5 font-mono text-[11px] font-medium text-ink-3">
        {label || "code"}
      </div>
      <Suspense
        fallback={
          <pre className="max-h-[420px] overflow-auto p-3">
            <code>{code}</code>
          </pre>
        }
      >
        <ReadOnlyCodeEditor
          language={language}
          theme={theme}
          value={code}
          readOnly
          compact
          onChange={() => undefined}
        />
      </Suspense>
    </div>
  );
}

const INLINE_COMPONENTS: Components = {
  p: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
};

function MermaidBlock({
  code,
  onOpenMedia,
}: {
  code: string;
  onOpenMedia?: (media: LessonMedia) => void;
}) {
  const [svg, setSvg] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState(true);
  const [themeKey, setThemeKey] = useState(
    () =>
      document
        .querySelector<HTMLElement>(".app-shell[data-theme]")
        ?.getAttribute("data-theme") ?? ""
  );

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".app-shell[data-theme]");
    if (!root) return;
    const observer = new MutationObserver(() => {
      setThemeKey(root.getAttribute("data-theme") ?? "");
    });
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    setSvg(null);
    setErrorMessage(null);
    setIsRendering(true);
    void (async () => {
      try {
        const id = `rich-mermaid-${crypto.randomUUID().replace(/-/g, "")}`;
        const rendered = await renderMermaidDiagram(code, id);
        if (active) {
          setSvg(rendered);
        }
      } catch (error) {
        if (active) {
          setSvg(null);
          setErrorMessage(
            error instanceof Error ? error.message : String(error)
          );
        }
      } finally {
        if (active) {
          setIsRendering(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [code, themeKey]);

  if (svg) {
    return (
      <div
        className="my-4 overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3 [&_svg]:mx-auto [&_svg]:max-w-full"
      >
        {onOpenMedia ? (
          <button
            type="button"
            aria-label="Enlarge lesson diagram"
            title="Enlarge lesson diagram"
            onClick={() =>
              onOpenMedia({ kind: "diagram", svg, title: "Lesson diagram" })
            }
            className="relative block w-full cursor-zoom-in"
          >
            <div dangerouslySetInnerHTML={{ __html: svg }} />
            <span className="mt-2 inline-flex rounded-pill border border-hairline bg-raised px-2 py-0.5 text-[11px] font-medium text-ink-3 shell:hidden">
              Tap to zoom
            </span>
          </button>
        ) : (
          <div dangerouslySetInnerHTML={{ __html: svg }} />
        )}
      </div>
    );
  }
  return (
    <div className="my-3">
      <p
        role={errorMessage ? "alert" : "status"}
        aria-live={errorMessage ? "assertive" : "polite"}
        className={`mb-2 text-[10px] ${
          errorMessage
            ? "text-[var(--color-warning)]"
            : "text-[var(--color-muted)]"
        }`}
      >
        {errorMessage
          ? `Diagram couldn't be shown. The diagram source is below. ${errorMessage}`
          : isRendering
            ? "Rendering diagram…"
            : "Mermaid source"}
      </p>
      <pre className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3">
        <code className="text-xs">{code}</code>
      </pre>
    </div>
  );
}

interface RichContentProps {
  children: string | null | undefined;
  className?: string;
  inline?: boolean;
  onOpenMedia?: (media: LessonMedia) => void;
}

export function RichContent({
  children,
  className,
  inline = false,
  onOpenMedia,
}: RichContentProps) {
  const theme = useNoesisStore((state) => state.preferences.theme);
  const markdown = useMemo(
    () => normalizeMathMarkdown(children ?? ""),
    [children]
  );
  const richComponents = useMemo<Components>(
    () => ({
      table: ({ children }) => (
        <div className="mobile-native-scroll max-w-full overflow-x-auto [&_td]:min-w-[6.5rem] [&_th]:min-w-[6.5rem]">
          <table>{children}</table>
        </div>
      ),
      code: ({ className: codeClassName, children: codeChildren }) => {
        if (codeClassName?.split(/\s+/).includes("language-mermaid")) {
          return (
            <MermaidBlock
              code={String(codeChildren).replace(/\n$/, "")}
              onOpenMedia={onOpenMedia}
            />
          );
        }
        return <code className={codeClassName}>{codeChildren}</code>;
      },
      pre: ({ className: preClassName, children }) => {
        if (containsMermaidBlock(children)) return <>{children}</>;

        const codeElement = findCodeElement(children);
        if (codeElement) {
          const codeLanguage = getCodeLanguage(codeElement.className);
          const code = getTextContent(codeElement.children).replace(
            /\n$/,
            ""
          );
          if (codeLanguage?.label.toLowerCase() === "mermaid") {
            return (
              <MermaidBlock code={code} onOpenMedia={onOpenMedia} />
            );
          }
          if (codeLanguage?.language === null) {
            return <pre className={preClassName}>{children}</pre>;
          }
          return (
            <LessonCodeBlock
              code={code}
              label={codeLanguage?.label ?? "code"}
              language={codeLanguage?.language ?? "auto"}
              theme={theme}
            />
          );
        }
        return <pre className={preClassName}>{children}</pre>;
      },
      img: ({ src, alt, title }) => {
        if (!src) return null;
        const image = (
          <img
            src={src}
            alt={alt ?? ""}
            title={title}
            loading="lazy"
            className={`max-h-[420px] max-w-full rounded-lg object-contain ${
              onOpenMedia ? "cursor-zoom-in" : ""
            }`}
          />
        );
        if (!onOpenMedia) return image;
        return (
          <button
            type="button"
            aria-label={`Enlarge image${alt ? `: ${alt}` : ""}`}
            title="Open image"
            onClick={() =>
              onOpenMedia({
                kind: "image",
                src,
                alt: alt ?? "",
                title: title ?? undefined,
              })
            }
            className="my-2 inline-flex max-w-full cursor-zoom-in"
          >
            {image}
          </button>
        );
      },
    }),
    [onOpenMedia, theme]
  );
  const rendered = (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[
        [
          rehypeKatex,
          { throwOnError: false, strict: false, minRuleThickness: 0.06 },
        ],
      ]}
      components={inline ? INLINE_COMPONENTS : richComponents}
    >
      {markdown}
    </ReactMarkdown>
  );

  return inline ? <>{rendered}</> : <div className={className}>{rendered}</div>;
}
