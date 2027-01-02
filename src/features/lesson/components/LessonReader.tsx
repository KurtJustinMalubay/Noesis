import {
  useEffect,
  useRef,
  useState,
  type TransitionEvent,
} from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  FileText,
  FileUp,
  LocateFixed,
  Maximize2,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  PanelRightClose,
  Plus,
  RefreshCw,
  SkipBack,
  SkipForward,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wrench,
} from "lucide-react";
import { ExcalidrawIcon } from "../../../shared/ui/ExcalidrawIcon";
import {
  isTtsSupported,
  speakWithAppVoice,
  splitMarkdownIntoSpeechSections,
  stopSpeaking,
} from "../../../utils/speech";
import {
  clearWordHighlight,
  collectDomWords,
  highlightSpokenWord,
  type DomWordEntry,
} from "../../../utils/wordHighlight";
import { normalizeEscapedMarkdownLineBreaks } from "../../../utils/normalizeEscapedMarkdownLineBreaks.ts";
import { shouldReduceMotion } from "../../../utils/motionProfile";
import { clampLessonPageIndex } from "../../../utils/lessonPages";
import type { GraphNode, LessonOutline, LessonPage } from "../../../types/domain";
import type { AppTheme } from "../../../ai/keyStore";
import {
  describeLessonStage,
  generateWorkedExample,
  type LessonGenerationStageState,
  type WorkedExampleTool,
} from "../../../ai/curriculumService";
import { stripLeadingLessonTitle } from "../../../ai/lessonResponse";
import {
  deleteLessonExample,
  listLessonExamples,
  saveLessonExample,
  updateLessonExample,
  type LessonExample,
} from "../../../db/repositories/lessonExampleRepo";
import { RichContent } from "../../../shared/ui/RichContent";
import { renderMermaidDiagram } from "../../../shared/ui/mermaidRenderer";
import { normalizeMermaidSource } from "../../../utils/mermaid";
import {
  LessonMediaViewer,
  type LessonMedia,
} from "../../../shared/ui/LessonMediaViewer";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import { awardXp } from "../../../db/repositories/gamificationRepo";
import { emitGamificationUpdate } from "../../../hooks/useGamification";
import { useCalmMode } from "../../../lib/calmMode";
import { hapticTap } from "../../../lib/haptics";
import { playPageTurnCue } from "../../../lib/sound";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { FocusSprintPill } from "../../gamification/components/FocusSprintPill";

const EXAMPLE_TOOLS: Array<{ id: WorkedExampleTool; label: string }> = [
  { id: "mermaid", label: "Diagram" },
  { id: "math", label: "Step-by-step math" },
  { id: "code", label: "Code walkthrough" },
  { id: "trace-table", label: "Trace table" },
  { id: "analogy", label: "Real-world analogy" },
  { id: "image", label: "Image" },
];

function parseExampleTools(value: string): WorkedExampleTool[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (tool): tool is WorkedExampleTool =>
        tool === "mermaid" ||
        tool === "math" ||
        tool === "code" ||
        tool === "trace-table" ||
        tool === "analogy" ||
        tool === "image"
    );
  } catch {
    return [];
  }
}

interface LessonReaderProps {
  node: GraphNode;
  theme: AppTheme;
  isOpen: boolean;
  companionOpen: boolean;
  isHydrating: boolean;
  hydrationError: string | null;
  generationStage: LessonGenerationStageState | null;
  lessonPages: LessonPage[];
  lessonOutline: LessonOutline | null;
  flashcardsEnabled: boolean;
  flashcardCount: number | null;
  isGeneratingFlashcards: boolean;
  hasSavedQuiz: boolean;
  isQuizAvailabilityLoaded: boolean;
  onClose: () => void;
  onRetryLesson: () => void;
  onStartLessonGeneration: () => void;
  onGenerateNextPage: () => void;
  onGenerateMorePage: () => void;
  onImportLessonPdf: (filePath: string) => Promise<void>;
  onRegenerateLesson: () => void;
  onRegeneratePage?: (pageIndex: number) => void;
  onGenerateFlashcards: () => void;
  onRequestCompletion: (nodeId: string) => void;
  onStartDiagnostic: (nodeId: string) => void;
  onOpenVisualBoard?: (node: GraphNode) => Promise<void>;
  onOpenTutor?: () => void;
  onToast: (message: string) => void;
}

export function LessonReader({
  node,
  theme,
  isOpen,
  companionOpen,
  isHydrating,
  hydrationError,
  generationStage,
  lessonPages,
  lessonOutline,
  flashcardsEnabled,
  flashcardCount,
  isGeneratingFlashcards,
  hasSavedQuiz,
  isQuizAvailabilityLoaded,
  onClose,
  onRetryLesson,
  onStartLessonGeneration,
  onGenerateNextPage,
  onGenerateMorePage,
  onImportLessonPdf,
  onRegenerateLesson,
  onRegeneratePage,
  onGenerateFlashcards,
  onRequestCompletion,
  onStartDiagnostic,
  onOpenVisualBoard,
  onOpenTutor,
  onToast,
}: LessonReaderProps) {
  const [isRendered, setIsRendered] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const isCalmMode = useCalmMode();
  const mermaidRef = useRef<HTMLDivElement>(null);
  const [mermaidSvg, setMermaidSvg] = useState<string | null>(null);
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const [isMermaidRendering, setIsMermaidRendering] = useState(false);
  const [activeMedia, setActiveMedia] = useState<LessonMedia | null>(null);
  const [examples, setExamples] = useState<LessonExample[]>([]);
  const [exampleToDelete, setExampleToDelete] =
    useState<LessonExample | null>(null);
  const [isExampleComposerOpen, setIsExampleComposerOpen] = useState(false);
  const [examplePrompt, setExamplePrompt] = useState("");
  const [exampleTools, setExampleTools] = useState<WorkedExampleTool[]>([]);
  const [isRegenerationConfirmationOpen, setIsRegenerationConfirmationOpen] =
    useState(false);
  const [isGeneratingExample, setIsGeneratingExample] = useState(false);
  const [isLessonToolsOpen, setIsLessonToolsOpen] = useState(false);
  const [isOpeningVisualBoard, setIsOpeningVisualBoard] = useState(false);
  const [isSpeakingLesson, setIsSpeakingLesson] = useState(false);
  const [isFollowingSpeech, setIsFollowingSpeech] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [isOutlineOpen, setIsOutlineOpen] = useState(false);
  const scrollTraceFillRef = useRef<HTMLDivElement | null>(null);
  const [xpToast, setXpToast] = useState<string | null>(null);
  const awardedSlidePagesRef = useRef<Set<string>>(new Set());
  const xpToastTimerRef = useRef<number | null>(null);
  const outlineContainerRef = useRef<HTMLDivElement | null>(null);
  const outlineTriggerRef = useRef<HTMLButtonElement | null>(null);
  const previousPageCountRef = useRef(lessonPages.length);
  const previousPageNodeRef = useRef(node.id);
  const shouldFollowGeneratedPageRef = useRef(false);
  const isFollowingSpeechRef = useRef(true);
  isFollowingSpeechRef.current = isFollowingSpeech;
  const [speechSectionIndex, setSpeechSectionIndex] = useState(0);
  const speechRunRef = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const regenerationConfirmationRef = useRef<HTMLDivElement | null>(null);
  const examplesSectionRef = useRef<HTMLElement | null>(null);
  const examplePromptRef = useRef<HTMLTextAreaElement | null>(null);
  const exampleComposerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const lessonToolsContainerRef = useRef<HTMLDivElement | null>(null);
  const lessonToolsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sectionRefs = useRef<Array<HTMLDivElement | null>>([]);
  const domWordsRef = useRef<DomWordEntry[]>([]);
  const wordCursorRef = useRef(0);
  const lastFollowScrollAtRef = useRef(0);
  const lastFollowCheckAtRef = useRef(0);
  const pendingFollowFrameRef = useRef<number | null>(null);
  const pendingFollowRangeRef = useRef<Range | null>(null);
  const cancelPendingFollow = () => {
    if (pendingFollowFrameRef.current !== null) {
      cancelAnimationFrame(pendingFollowFrameRef.current);
      pendingFollowFrameRef.current = null;
    }
    pendingFollowRangeRef.current = null;
  };
  const [streamedExample, setStreamedExample] = useState("");
  const exampleAbortRef = useRef<AbortController | null>(null);
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;
  const enterFramesRef = useRef<number[]>([]);
  const enterFallbackRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) setExampleToDelete(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) setActiveMedia(null);
  }, [isOpen]);

  useEffect(() => {
    setIsRegenerationConfirmationOpen(false);
    setIsLessonToolsOpen(false);
    setIsOutlineOpen(false);
    setPageIndex(0);
    speechRunRef.current += 1;
    stopSpeaking();
    clearWordHighlight();
    cancelPendingFollow();
    setIsSpeakingLesson(false);
    setSpeechSectionIndex(0);
    setXpToast(null);
    awardedSlidePagesRef.current.clear();
    if (xpToastTimerRef.current !== null) {
      window.clearTimeout(xpToastTimerRef.current);
      xpToastTimerRef.current = null;
    }
  }, [node.id]);

  useEffect(() => {
    const previousNode = previousPageNodeRef.current;
    const previousCount = previousPageCountRef.current;
    const shouldFollow = shouldFollowGeneratedPageRef.current;
    previousPageNodeRef.current = node.id;
    previousPageCountRef.current = lessonPages.length;
    if (previousNode !== node.id) return;
    if (
      lessonPages.length > previousCount &&
      previousCount > 0 &&
      shouldFollow
    ) {
      setPageIndex(lessonPages.length - 1);
    }
    if (lessonPages.length < previousCount) {
      setPageIndex((current) =>
        Math.max(0, Math.min(current, lessonPages.length - 1))
      );
    }
    if (!isHydrating) {
      shouldFollowGeneratedPageRef.current = false;
    }
  }, [isHydrating, lessonPages.length, node.id]);

  useEffect(() => {
    if (!isOpen || !isOutlineOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !outlineContainerRef.current?.contains(event.target)
      ) {
        setIsOutlineOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [isOutlineOpen, isOpen]);

  useEffect(() => {
    if (!isOpen || !isLessonToolsOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !lessonToolsContainerRef.current?.contains(event.target)
      ) {
        setIsLessonToolsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [isLessonToolsOpen, isOpen]);

  useEffect(() => {
    if (!isOpen) {
      speechRunRef.current += 1;
      stopSpeaking();
      clearWordHighlight();
      cancelPendingFollow();
      setIsSpeakingLesson(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      speechRunRef.current += 1;
      stopSpeaking();
      clearWordHighlight();
      cancelPendingFollow();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      event.preventDefault();
      if (activeMedia) {
        setActiveMedia(null);
      } else if (isRegenerationConfirmationOpen) {
        setIsRegenerationConfirmationOpen(false);
        lessonToolsTriggerRef.current?.focus({ preventScroll: true });
      } else if (isOutlineOpen) {
        setIsOutlineOpen(false);
        outlineTriggerRef.current?.focus({ preventScroll: true });
      } else if (isLessonToolsOpen) {
        setIsLessonToolsOpen(false);
        lessonToolsTriggerRef.current?.focus({ preventScroll: true });
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [
    activeMedia,
    isLessonToolsOpen,
    isOpen,
    isOutlineOpen,
    isRegenerationConfirmationOpen,
    onClose,
  ]);

  useEffect(() => {
    if (!isOpen || !isRegenerationConfirmationOpen) return;
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest(
          '#lesson-regeneration-confirmation, [aria-controls="lesson-regeneration-confirmation"]'
        )
      ) {
        return;
      }
      setIsRegenerationConfirmationOpen(false);
    };
    window.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      window.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [isOpen, isRegenerationConfirmationOpen]);

  useEffect(() => {
    enterFramesRef.current.forEach((frame) => cancelAnimationFrame(frame));
    enterFramesRef.current = [];
    if (enterFallbackRef.current !== null) {
      window.clearTimeout(enterFallbackRef.current);
      enterFallbackRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    if (isOpen) {
      setIsRendered(true);
      setIsVisible(false);
      if (typeof window.requestAnimationFrame === "function") {
        const firstFrame = window.requestAnimationFrame(() => {
          const secondFrame = window.requestAnimationFrame(() =>
            setIsVisible(true)
          );
          enterFramesRef.current = [secondFrame];
        });
        enterFramesRef.current = [firstFrame];
      }
      enterFallbackRef.current = window.setTimeout(
        () => setIsVisible(true),
        120
      );
    } else {
      setIsVisible(false);
      if (
        shouldReduceMotion()
      ) {
        setIsRendered(false);
      } else {
        exitTimerRef.current = window.setTimeout(
          () => setIsRendered(false),
          320
        );
      }
    }

    return () => {
      enterFramesRef.current.forEach((frame) => cancelAnimationFrame(frame));
      if (enterFallbackRef.current !== null) {
        window.clearTimeout(enterFallbackRef.current);
        enterFallbackRef.current = null;
      }
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, [isOpen]);

  useEffect(() => {
    let active = true;
    setExamples([]);
    void listLessonExamples(node.id)
      .then((loaded) => {
        if (active) setExamples(loaded);
      })
      .catch((error: unknown) => {
        if (active) {
          onToastRef.current(
            error instanceof Error ? error.message : String(error)
          );
        }
      });
    return () => {
      active = false;
      exampleAbortRef.current?.abort();
    };
  }, [node.id]);

  const showXpToast = (message: string) => {
    if (isCalmMode) return;
    setXpToast(message);
    if (xpToastTimerRef.current !== null) {
      window.clearTimeout(xpToastTimerRef.current);
    }
    xpToastTimerRef.current = window.setTimeout(() => {
      setXpToast(null);
      xpToastTimerRef.current = null;
    }, 1600);
  };

  const awardLessonSlideXp = async (targetPageIndex: number) => {
    if (!node.id) return;
    const ref = `lesson:${node.id}:page:${targetPageIndex}`;
    if (awardedSlidePagesRef.current.has(ref)) return;
    awardedSlidePagesRef.current.add(ref);
    try {
      const result = await awardXp({
        eventType: "lesson_slide",
        referenceId: ref,
      });
      if (result.awarded > 0) {
        showXpToast(`+${result.awarded} XP`);
        emitGamificationUpdate();
      }
    } catch {
      // Non-blocking: lesson reading should continue even if XP persistence fails.
    }
  };

  const generateExample = async (existing?: LessonExample) => {
    const tools = existing ? parseExampleTools(existing.tools_json) : exampleTools;
    const prompt = existing?.user_prompt ?? examplePrompt;
    const id = existing?.id ?? crypto.randomUUID();
    const controller = new AbortController();
    exampleAbortRef.current = controller;
    setIsGeneratingExample(true);
    setStreamedExample("");
    try {
      const content = await generateWorkedExample(node, prompt, tools, {
        signal: controller.signal,
        onChunk: (chunk) => setStreamedExample((current) => current + chunk),
      });
      const record: LessonExample = {
        id,
        node_id: node.id,
        user_prompt: prompt,
        tools_json: JSON.stringify(tools),
        content_markdown: content,
        created_at: existing?.created_at ?? new Date().toISOString(),
      };
      if (existing) {
        await updateLessonExample(record);
        setExamples((current) =>
          current.map((item) => (item.id === id ? record : item))
        );
      } else {
        await saveLessonExample(record);
        setExamples((current) => [...current, record]);
        setExamplePrompt("");
        setExampleTools([]);
      }
      setStreamedExample("");
      setIsExampleComposerOpen(false);
      onToast(existing ? "Worked example regenerated." : "Worked example added.");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        onToast(error instanceof Error ? error.message : String(error));
      }
    } finally {
      if (exampleAbortRef.current === controller) {
        exampleAbortRef.current = null;
        setIsGeneratingExample(false);
        setStreamedExample("");
      }
    }
  };

  const openExampleComposer = () => {
    setIsExampleComposerOpen(true);
    window.requestAnimationFrame(() => {
      scrollWithinContainer(examplesSectionRef.current, {
        behavior: shouldReduceMotion() ? "auto" : "smooth",
        block: "start",
      });
      window.requestAnimationFrame(() =>
        examplePromptRef.current?.focus({ preventScroll: true })
      );
    });
  };

  const closeExampleComposer = () => {
    setIsExampleComposerOpen(false);
    window.requestAnimationFrame(() =>
      exampleComposerTriggerRef.current?.focus({ preventScroll: true })
    );
  };

  const toggleRegenerationConfirmation = () => {
    const shouldOpen = !isRegenerationConfirmationOpen;
    setIsRegenerationConfirmationOpen(shouldOpen);
    if (shouldOpen) {
      window.requestAnimationFrame(() => {
        const confirmation = regenerationConfirmationRef.current;
        scrollWithinContainer(confirmation, {
          behavior: shouldReduceMotion() ? "auto" : "smooth",
          block: "center",
        });
        confirmation?.focus({ preventScroll: true });
      });
    } else {
      lessonToolsTriggerRef.current?.focus({ preventScroll: true });
    }
  };

  const removeExample = async () => {
    if (!exampleToDelete) return;
    await deleteLessonExample(exampleToDelete.id);
    setExamples((current) =>
      current.filter((example) => example.id !== exampleToDelete.id)
    );
    onToast("Worked example deleted.");
  };

  const copyExample = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      onToast("Worked example copied.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  const pageCount = lessonPages.length;
  const canShowMorePageSlot = lessonPages.length > 0;
  const navigablePageSlots =
    lessonPages.length + (canShowMorePageSlot ? 1 : 0);
  const clampedPageIndex = clampLessonPageIndex(
    pageIndex,
    navigablePageSlots
  );
  const isMorePageSlot =
    canShowMorePageSlot && clampedPageIndex >= lessonPages.length;
  const activePage = isMorePageSlot
    ? null
    : (lessonPages[clampedPageIndex] ?? null);
  const lastSelectablePageIndex = Math.max(0, navigablePageSlots - 1);
  const nextOutlinePage = lessonOutline?.pages[lessonPages.length] ?? null;
  const outlinePages = lessonPages.map((page, index) => ({
    title:
      page.title.trim() ||
      lessonOutline?.pages[index]?.title ||
      `Page ${index + 1}`,
    summary: lessonOutline?.pages[index]?.summary ?? "",
  }));
  const outlineSummary = lessonOutline?.summary?.trim() ?? "";
  const generationStageDescription = generationStage
    ? describeLessonStage(generationStage)
    : null;
  const goToLessonPage = (nextIndex: number) => {
    const next = clampLessonPageIndex(nextIndex, navigablePageSlots);
    setPageIndex((current) => {
      const currentClamped = clampLessonPageIndex(current, navigablePageSlots);
      if (next !== currentClamped) {
        hapticTap();
        playPageTurnCue();
      }
      if (next > currentClamped && !isMorePageSlot && activePage) {
        void awardLessonSlideXp(currentClamped);
      }
      return next;
    });
  };

  const awardActivePageXp = () => {
    if (!isMorePageSlot && activePage) {
      void awardLessonSlideXp(clampedPageIndex);
    }
  };

  useEffect(() => {
    if (!isOpen || navigablePageSlots <= 1) return;
    const handleArrowKey = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey
      ) {
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        activeMedia ||
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      if (event.key === "ArrowLeft" && clampedPageIndex > 0) {
        event.preventDefault();
        goToLessonPage(clampedPageIndex - 1);
      } else if (
        event.key === "ArrowRight" &&
        clampedPageIndex < lastSelectablePageIndex
      ) {
        event.preventDefault();
        goToLessonPage(clampedPageIndex + 1);
      }
    };
    window.addEventListener("keydown", handleArrowKey);
    return () => window.removeEventListener("keydown", handleArrowKey);
  });

  // The mobile footer is intentionally persistent (Quiz / Complete must stay
  // reachable); scroll only drives the slim reading trace beneath the header.
  const handleReaderScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const maxScrollTop = el.scrollHeight - el.clientHeight;
    const progress =
      maxScrollTop > 0
        ? Math.min(1, Math.max(0, el.scrollTop / maxScrollTop))
        : 0;
    if (scrollTraceFillRef.current) {
      scrollTraceFillRef.current.style.transform = `scaleX(${progress})`;
    }
  };

  const handleImportPdf = async () => {
    if (isHydrating) return;
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!selected || Array.isArray(selected)) return;
      shouldFollowGeneratedPageRef.current = false;
      await onImportLessonPdf(selected);
    } catch (error) {
      onToast(error instanceof Error ? error.message : String(error));
    }
  };

  useEffect(() => {
    speechRunRef.current += 1;
    stopSpeaking();
    clearWordHighlight();
    cancelPendingFollow();
    setIsSpeakingLesson(false);
    setSpeechSectionIndex(0);
  }, [clampedPageIndex]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (container) container.scrollTop = 0;
    if (scrollTraceFillRef.current) {
      scrollTraceFillRef.current.style.transform = "scaleX(0)";
    }
  }, [clampedPageIndex, node.id]);

  const mermaidCode = isMorePageSlot
    ? ""
    : normalizeMermaidSource(
        activePage
          ? (activePage.mermaid_diagram ?? "")
          : (node.mermaid_diagram ?? "")
      );

  const openVisualBoard = async () => {
    if (!onOpenVisualBoard || isOpeningVisualBoard) return;
    setIsOpeningVisualBoard(true);
    try {
      await onOpenVisualBoard(node);
    } catch (error) {
      onToast(
        `Couldn't open the visual board: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    } finally {
      setIsOpeningVisualBoard(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function renderDiagram() {
      if (!mermaidCode) {
        setMermaidSvg(null);
        setMermaidError(null);
        setIsMermaidRendering(false);
        return;
      }
      setMermaidSvg(null);
      setMermaidError(null);
      setIsMermaidRendering(true);
      try {
        const id = `mermaid-${node.id.replace(
          /[^a-z0-9]/gi,
          ""
        )}-${crypto.randomUUID().replace(/-/g, "")}`;
        const svg = await renderMermaidDiagram(mermaidCode, id);
        if (!cancelled) {
          setMermaidSvg(svg);
        }
      } catch (error) {
        if (!cancelled) {
          setMermaidSvg(null);
          setMermaidError(
            error instanceof Error ? error.message : String(error)
          );
        }
      } finally {
        if (!cancelled) {
          setIsMermaidRendering(false);
        }
      }
    }
    renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [node.id, mermaidCode, theme]);

  let citations: string[] = [];
  if (node.source_citations) {
    try {
      citations = JSON.parse(node.source_citations) as string[];
    } catch {
      citations = [];
    }
  }
  const hasStudyTools = node.is_hydrated === 1 || citations.length > 0;

  const handleTransitionEnd = (event: TransitionEvent<HTMLElement>) => {
    if (
      isOpen ||
      event.target !== event.currentTarget ||
      event.propertyName !== "transform"
    ) {
      return;
    }
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    setIsRendered(false);
  };

  const aggregateLessonMarkdown = normalizeEscapedMarkdownLineBreaks(
    node.lesson_markdown ?? ""
  );
  const pageMarkdown = isMorePageSlot
    ? ""
    : activePage
      ? normalizeEscapedMarkdownLineBreaks(activePage.markdown)
      : aggregateLessonMarkdown;
  const displayLessonMarkdown = stripLeadingLessonTitle(pageMarkdown);
  const speechSections =
    displayLessonMarkdown && !isHydrating
      ? splitMarkdownIntoSpeechSections(node.title, displayLessonMarkdown)
      : [];
  const clampedSectionIndex = Math.min(
    speechSectionIndex,
    Math.max(0, speechSections.length - 1)
  );
  const activeSpeechSection = speechSections[clampedSectionIndex] ?? null;
  const hasLessonSpeech = isTtsSupported() && speechSections.length > 0;

  const stopLessonSpeech = () => {
    speechRunRef.current += 1;
    stopSpeaking();
    clearWordHighlight();
    cancelPendingFollow();
    setIsSpeakingLesson(false);
  };

  const scrollRangeIntoFollowBand = (range: Range) => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const now = performance.now();
    pendingFollowRangeRef.current = range;
    if (
      now - lastFollowCheckAtRef.current < 100 ||
      pendingFollowFrameRef.current !== null
    ) {
      return;
    }
    lastFollowCheckAtRef.current = now;

    pendingFollowFrameRef.current = requestAnimationFrame(() => {
      pendingFollowFrameRef.current = null;
      if (!isFollowingSpeechRef.current) return;
      const currentRange = pendingFollowRangeRef.current;
      pendingFollowRangeRef.current = null;
      if (!currentRange) return;
      const wordRect = currentRange.getBoundingClientRect();
      if (wordRect.height === 0 && wordRect.width === 0) return;
      const containerRect = container.getBoundingClientRect();
      const topThreshold = containerRect.top + containerRect.height * 0.18;
      const bottomThreshold = containerRect.bottom - containerRect.height * 0.22;

      const checkTime = performance.now();
      if (
        (wordRect.top < topThreshold || wordRect.bottom > bottomThreshold) &&
        checkTime - lastFollowScrollAtRef.current >= 250
      ) {
        lastFollowScrollAtRef.current = checkTime;
        const targetCenter = containerRect.top + containerRect.height * 0.42;
        const delta = wordRect.top - targetCenter;
        container.scrollBy({ top: delta, behavior: "smooth" });
      }
    });
  };

  const speakLessonSection = (index: number) => {
    if (speechSections.length === 0) return;
    const bounded = Math.max(0, Math.min(speechSections.length - 1, index));
    const runId = speechRunRef.current + 1;
    speechRunRef.current = runId;
    setSpeechSectionIndex(bounded);
    setIsSpeakingLesson(true);
    setIsFollowingSpeech(true);
    clearWordHighlight();
    wordCursorRef.current = 0;

    const sectionEl = sectionRefs.current[bounded];
    domWordsRef.current = sectionEl ? collectDomWords(sectionEl) : [];

    speakWithAppVoice(speechSections[bounded].text, {
      onStart: () => {
        if (speechRunRef.current === runId) {
          setIsSpeakingLesson(true);
          const el = sectionRefs.current[bounded];
          if (el && domWordsRef.current.length === 0) {
            domWordsRef.current = collectDomWords(el);
          }
        }
      },
      onWord: (progress) => {
        if (speechRunRef.current !== runId) return;
        if (domWordsRef.current.length === 0) {
          const el = sectionRefs.current[bounded];
          if (el) domWordsRef.current = collectDomWords(el);
        }
        const ratio =
          progress.totalChars > 0 ? progress.charIndex / progress.totalChars : 0;
        const { matchedIndex, range } = highlightSpokenWord(
          domWordsRef.current,
          progress.word,
          ratio,
          wordCursorRef.current
        );
        wordCursorRef.current = matchedIndex;
        if (isFollowingSpeechRef.current && range) {
          scrollRangeIntoFollowBand(range);
        }
      },
      onEnd: () => {
        if (speechRunRef.current !== runId) return;
        clearWordHighlight();
        if (bounded + 1 < speechSections.length) {
          speakLessonSection(bounded + 1);
        } else {
          setIsSpeakingLesson(false);
        }
      },
      onError: (msg) => {
        if (speechRunRef.current !== runId) return;
        clearWordHighlight();
        setIsSpeakingLesson(false);
        onToast?.(msg);
      },
    });
  };

  useEffect(() => {
    if (!isSpeakingLesson || !isFollowingSpeech) return;
    const target = sectionRefs.current[clampedSectionIndex];
    const container = scrollContainerRef.current;
    if (!target || !container) return;
    const targetRect = target.getBoundingClientRect();
    const containerRect = container.getBoundingClientRect();
    const isAlreadyVisible =
      targetRect.top >= containerRect.top &&
      targetRect.top <= containerRect.bottom - 80;
    if (!isAlreadyVisible) {
      lastFollowScrollAtRef.current = performance.now();
      scrollWithinContainer(target, { behavior: "smooth", block: "nearest" });
    }
  }, [isSpeakingLesson, isFollowingSpeech, clampedSectionIndex]);

  const lessonToolsMenu =
    onOpenVisualBoard || node.is_hydrated === 1 ? (
      <div
        ref={lessonToolsContainerRef}
        className="relative"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !isLessonToolsOpen) return;
          event.preventDefault();
          event.stopPropagation();
          setIsLessonToolsOpen(false);
          lessonToolsTriggerRef.current?.focus({
            preventScroll: true,
          });
        }}
      >
        <button
          type="button"
          ref={lessonToolsTriggerRef}
          onClick={() => setIsLessonToolsOpen((open) => !open)}
          aria-label={
            isOpeningVisualBoard ? "Opening visual board" : "More lesson tools"
          }
          aria-expanded={isLessonToolsOpen}
          aria-controls={isLessonToolsOpen ? "lesson-more-tools" : undefined}
          title={
            isOpeningVisualBoard ? "Opening visual board" : "More lesson tools"
          }
          className={`flex h-9 w-9 items-center justify-center rounded-control transition ${
            isLessonToolsOpen
              ? "bg-well text-ink-1"
              : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
          }`}
        >
          {isOpeningVisualBoard ? (
            <RefreshCw className="h-4 w-4 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          ) : (
            <MoreHorizontal className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          )}
        </button>
        {isLessonToolsOpen && (
          <div
            id="lesson-more-tools"
            role="group"
            aria-label="More lesson tools"
            className="absolute right-0 top-full z-40 mt-1.5 flex min-w-52 flex-col gap-0.5 rounded-card border border-hairline bg-overlay p-1 text-ink-1 shadow-overlay"
          >
            {onOpenVisualBoard && (
              <button
                type="button"
                onClick={() => {
                  setIsLessonToolsOpen(false);
                  void openVisualBoard();
                }}
                disabled={isHydrating || isOpeningVisualBoard}
                className="inline-flex min-h-11 shell:min-h-9 items-center gap-2.5 rounded-control px-2.5 text-left text-[13px] font-medium text-ink-1 transition hover:bg-[var(--color-hover)] disabled:cursor-wait disabled:opacity-50"
              >
                <ExcalidrawIcon className="h-4 w-4 text-ink-2" />
                {isOpeningVisualBoard ? "Opening visual board…" : "Visual board"}
              </button>
            )}
            {onRegeneratePage && activePage && !isMorePageSlot && (
              <button
                type="button"
                onClick={() => {
                  setIsLessonToolsOpen(false);
                  onRegeneratePage(activePage.page_index);
                }}
                disabled={isHydrating}
                title={`Rewrite only page ${clampedPageIndex + 1} without losing other pages.`}
                className="inline-flex min-h-11 shell:min-h-9 items-center gap-2.5 rounded-control px-2.5 text-left text-[13px] font-medium text-ink-1 transition hover:bg-[var(--color-hover)] disabled:cursor-wait disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Regenerate this page
              </button>
            )}
            {node.is_hydrated === 1 && (
              <button
                type="button"
                onClick={() => {
                  setIsLessonToolsOpen(false);
                  toggleRegenerationConfirmation();
                }}
                disabled={isHydrating}
                aria-expanded={isRegenerationConfirmationOpen}
                aria-controls={
                  isRegenerationConfirmationOpen
                    ? "lesson-regeneration-confirmation"
                    : undefined
                }
                title="Replace the lesson. Saved worked examples, quizzes, and progress are kept."
                className="inline-flex min-h-11 shell:min-h-9 items-center gap-2.5 rounded-control px-2.5 text-left text-[13px] font-medium text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:cursor-wait disabled:opacity-50"
              >
                <RefreshCw className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Regenerate whole lesson
              </button>
            )}
          </div>
        )}
      </div>
    ) : null;

  if (!isRendered) return null;

  return (
    <aside
      onTransitionEnd={handleTransitionEnd}
      aria-hidden={!isOpen}
      inert={!isOpen}
      data-tutor-open={companionOpen}
      className={`lesson-reader-panel absolute inset-y-0 right-0 flex h-full max-w-full flex-col overflow-hidden border-l border-hairline bg-canvas ${
        isExpanded ? "lesson-reader-panel-expanded" : ""
      } ${
        isVisible ? "lesson-reader-panel-visible" : ""
      }`}
    >
      <div className="relative z-20 border-b border-hairline bg-canvas px-3 py-2 shell:px-5 shell:py-2.5">
        <div className="flex items-center justify-between gap-2 shell:gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[12px] font-medium text-ink-3 shell:gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-11 w-11 -ml-1.5 shrink-0 items-center justify-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] shell:hidden"
              aria-label="Back"
              title="Close lesson"
            >
              <ArrowLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
            <BookOpen className="hidden h-3.5 w-3.5 shrink-0 shell:block" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            <span className="truncate text-[14px] font-medium text-ink-1 shell:text-[12px] shell:text-ink-3">
              <span className="shell:hidden">{node.title}</span>
              <span className="hidden shell:inline">Concept {node.layer_index + 1}</span>
            </span>
            {node.status === "mastered" && (
              <span className="hidden shrink-0 items-center gap-1.5 text-[12px] font-medium text-ink-2 shell:inline-flex">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-success" />
                Mastered
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5 shell:gap-1">
            <div className="hidden shell:block">
              <FocusSprintPill
                workspaceId={node.workspace_id}
                nodeId={node.id}
                label={node.title}
              />
            </div>
            {hasLessonSpeech && (
              <button
                type="button"
                data-panel-header-btn="true"
                onClick={() => {
                  if (isSpeakingLesson) {
                    stopLessonSpeech();
                    return;
                  }
                  speakLessonSection(clampedSectionIndex);
                }}
                aria-pressed={isSpeakingLesson}
                aria-label={
                  isSpeakingLesson ? "Stop reading lesson" : "Listen to lesson"
                }
                title={isSpeakingLesson ? "Stop reading" : "Listen to lesson"}
                className={`inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-control px-2 text-[12px] font-medium motion-safe:transition-colors motion-reduce:transition-none shell:h-9 shell:min-w-0 ${
                  isSpeakingLesson
                    ? "bg-accent-soft text-accent"
                    : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                }`}
              >
                {isSpeakingLesson ? (
                  <Square className="h-3.5 w-3.5 fill-current" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                )}
                <span className="hidden shell:inline">
                  {isSpeakingLesson ? "Stop" : "Listen"}
                </span>
              </button>
            )}
            {onOpenTutor && (
              <button
                type="button"
                data-panel-header-btn="true"
                data-guide-action="tutor"
                onClick={onOpenTutor}
                aria-label={companionOpen ? "Tutor is open" : "Open tutor"}
                aria-pressed={companionOpen}
                title={companionOpen ? "Tutor is open" : "Ask the tutor about this lesson"}
                className={`inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-control border px-2 text-[12px] font-medium transition shell:h-9 shell:min-w-0 shell:px-2.5 ${
                  companionOpen
                    ? "border-accent bg-accent-soft text-accent"
                    : "border-transparent bg-transparent text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1 shell:border-hairline shell:bg-raised shell:text-ink-1 shell:hover:border-strong-line"
                }`}
              >
                <MessageSquare className="h-4 w-4 shrink-0 shell:h-3.5 shell:w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <span className="hidden shell:inline">Tutor</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded((expanded) => !expanded)}
              data-panel-expand="true"
              className="panel-expand-toggle hidden h-9 w-9 items-center justify-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 shell:flex"
              aria-label={
                isExpanded ? "Collapse lesson panel" : "Expand lesson panel"
              }
              aria-pressed={isExpanded}
              title={isExpanded ? "Restore panel size" : "Expand panel"}
            >
              {isExpanded ? (
                <Minimize2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              ) : (
                <Maximize2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              )}
            </button>
            {lessonToolsMenu}
            <button
              type="button"
              onClick={onClose}
              className="group/close hidden h-9 w-9 items-center justify-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] shell:flex"
              aria-label="Close lesson"
              title="Close lesson"
            >
              <PanelRightClose className="h-4 w-4 motion-safe:transition-transform motion-safe:duration-150 group-hover/close:translate-x-px motion-reduce:transform-none motion-reduce:transition-none" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Continuous reading trace: slim h-1 progress bar flush beneath the header hairline */}
      <div
        aria-hidden="true"
        className="relative z-10 h-1 shrink-0 overflow-hidden bg-transparent"
      >
        <div
          ref={scrollTraceFillRef}
          className="absolute inset-0 origin-left rounded-r-full bg-accent"
          style={{ transform: "scaleX(0)" }}
        />
      </div>

      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div
        ref={scrollContainerRef}
        onScroll={handleReaderScroll}
        onWheel={() => {
          if (isSpeakingLesson && isFollowingSpeech) {
            setIsFollowingSpeech(false);
          }
        }}
        onTouchMove={() => {
          if (isSpeakingLesson && isFollowingSpeech) {
            setIsFollowingSpeech(false);
          }
        }}
        className={`lesson-reader-content mobile-native-scroll relative min-w-0 flex-1 overflow-y-auto bg-canvas px-5 py-7 select-text sm:px-8 ${
          lessonPages.length > 0 ? "pb-28" : "pb-10"
        } ${isExpanded ? "lesson-reader-content-expanded" : ""}`}
      >
        <div className="mx-auto w-full max-w-[64ch] space-y-6">
        <header className="min-w-0 pb-1">
          <h2 className="min-w-0 break-words font-serif text-[26px] font-medium leading-[1.18] tracking-[-0.02em] text-ink-1">
            {node.title}
          </h2>
          <p className="mt-2 min-w-0 max-w-[60ch] break-words text-[14px] leading-[1.55] text-ink-2">
            <RichContent inline>{node.summary_hint}</RichContent>
          </p>
          {activePage && !isMorePageSlot && lessonPages.length > 0 && (() => {
            const wordCount = activePage.markdown
              .trim()
              .split(/\s+/)
              .filter(Boolean).length;
            const readMinutes = Math.max(1, Math.round(wordCount / 200));
            return (
              <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-hairline pb-4 text-[12px] text-ink-3">
                <span className="font-mono tabular-nums">
                  {clampedPageIndex + 1} / {pageCount}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">~{readMinutes} min read</span>
                {activePage.title && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="min-w-0 truncate text-ink-2">
                      {activePage.title}
                    </span>
                  </>
                )}
              </div>
            );
          })()}
        </header>
        {hydrationError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-card border border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[var(--color-warning-soft)] p-3.5 text-[13px]"
          >
            <div className="min-w-0 space-y-0.5">
              <p className="font-medium leading-5 text-ink-1">
                {node.is_hydrated === 1
                  ? "Couldn't finish this lesson"
                  : "Couldn't generate this lesson"}
              </p>
              <p className="break-words text-[12px] leading-5 text-ink-2">
                {hydrationError}
              </p>
            </div>
            <button
              type="button"
              onClick={onRetryLesson}
              className="btn-tactile btn-tactile-secondary min-h-11 shell:min-h-9 shrink-0 rounded-control px-3 py-1.5 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
            >
              Retry
            </button>
          </div>
        )}
        {isHydrating && node.is_hydrated !== 1 ? (
          <div className="flex min-h-48 flex-col items-center justify-center">
            <GenerationStatus
              label={generationStageDescription?.label ?? "Generating lesson…"}
              detail={generationStageDescription?.detail ?? "Using your documents"}
              className="w-full max-w-md"
            />
          </div>
        ) : isMorePageSlot ? (
          <div className="flex min-h-64 flex-col items-center justify-center rounded-card border border-dashed border-strong-line bg-well px-5 py-8 text-center">
            {isHydrating ? (
              <GenerationStatus
                label={
                  generationStageDescription?.label ??
                  "Generating the next page…"
                }
                detail={
                  generationStageDescription?.detail ??
                  `Continuing from page ${lessonPages.length}.`
                }
                className="w-full max-w-md"
              />
            ) : (
              <>
                <BookOpen
                  className="h-5 w-5 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                <p className="mt-2.5 font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
                  Continue this lesson
                </p>
                {nextOutlinePage ? (
                  <>
                    <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-5 text-ink-2">
                      Next page:{" "}
                      <span className="font-medium text-ink-1">
                        {nextOutlinePage.title}
                      </span>
                    </p>
                    {nextOutlinePage.summary && (
                      <p className="mx-auto mt-1 max-w-sm text-[12px] leading-5 text-ink-3">
                        {nextOutlinePage.summary}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        shouldFollowGeneratedPageRef.current = true;
                        onGenerateNextPage();
                      }}
                      disabled={isHydrating}
                      aria-label="Generate next lesson page"
                      title="Generate the next planned page"
                      className="btn-tactile btn-tactile-primary mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control px-4 py-2 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      Generate next page
                    </button>
                  </>
                ) : (
                  <>
                    <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-5 text-ink-2">
                      You're at the end of this lesson. Generate another page
                      to keep going from page {lessonPages.length}.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        shouldFollowGeneratedPageRef.current = true;
                        onGenerateMorePage();
                      }}
                      disabled={isHydrating}
                      aria-label="Add another lesson page"
                      title="Generate another page after the last page"
                      className="btn-tactile btn-tactile-primary mt-5 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control px-4 py-2 text-[13px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      Add another page
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        ) : (
          <>
            {isHydrating && node.is_hydrated === 1 && (
              <GenerationStatus
                label={generationStageDescription?.label ?? "Updating this lesson…"}
                detail={
                  generationStageDescription?.detail ??
                  "Your current version stays available until the new one is ready."
                }
              />
            )}
            {mermaidSvg && (
              <div className="rounded-card border border-hairline bg-raised p-4 shadow-card">
                <p className="mb-3 text-[12px] font-medium text-ink-3">
                  Diagram
                </p>
                <button
                  type="button"
                  aria-label="Enlarge lesson diagram"
                  title="Enlarge lesson diagram"
                  onClick={() =>
                    setActiveMedia({
                      kind: "diagram",
                      svg: mermaidSvg,
                      title: `${node.title} — Diagram`,
                    })
                  }
                  className="mermaid-wrap flex w-full cursor-zoom-in justify-center overflow-x-auto hover:bg-[var(--color-hover)] rounded-control [&_svg]:max-h-[260px]"
                >
                  <div
                    ref={mermaidRef}
                    dangerouslySetInnerHTML={{ __html: mermaidSvg }}
                  />
                </button>
              </div>
            )}
            {isMermaidRendering && (
              <p
                role="status"
                aria-live="polite"
                className="rounded-control border border-hairline bg-well px-3 py-2 text-[12px] text-ink-3"
              >
                Rendering diagram…
              </p>
            )}
            {mermaidError && (
              <div
                role="alert"
                className="rounded-card border border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[var(--color-warning-soft)] p-3.5 text-[12px] text-ink-1"
              >
                <p className="break-words">
                  Diagram couldn't be shown. The diagram source is below.
                  {mermaidError ? ` ${mermaidError}` : ""}
                </p>
                <pre className="mt-2 max-h-56 overflow-auto rounded-control border border-hairline bg-raised p-3 font-mono text-[11px] leading-5 text-ink-1">
                  <code>{mermaidCode}</code>
                </pre>
              </div>
            )}

            {isRegenerationConfirmationOpen && (
              <div
                ref={regenerationConfirmationRef}
                id="lesson-regeneration-confirmation"
                role="group"
                aria-label="Confirm lesson regeneration"
                tabIndex={-1}
                className="space-y-3 rounded-card border border-[color-mix(in_srgb,var(--color-warning)_36%,transparent)] bg-[var(--color-warning-soft)] p-3.5"
              >
                <p className="text-[13px] leading-5 text-ink-1">
                  Regenerate this lesson? The lesson, diagram, and sources
                  will be replaced. Worked examples, quizzes, and study
                  progress will be kept.
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setIsRegenerationConfirmationOpen(false)
                    }
                    className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center rounded-control px-3 py-1.5 text-[12px] font-medium"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRegenerationConfirmationOpen(false);
                      onRegenerateLesson();
                    }}
                    className="btn-tactile btn-tactile-primary inline-flex min-h-11 shell:min-h-9 items-center rounded-control px-3 py-1.5 text-[12px] font-medium"
                  >
                    Regenerate
                  </button>
                </div>
              </div>
            )}
            {speechSections.length > 0 ? (
              <div className="space-y-4">
                {speechSections.map((section, index) => {
                  const isCurrentSection =
                    isSpeakingLesson && index === clampedSectionIndex;
                  return (
                    <div
                      key={section.id}
                      ref={(el) => {
                        sectionRefs.current[index] = el;
                      }}
                      className={`-mx-2 rounded-control px-2 py-1 transition-colors duration-200 ${
                        isCurrentSection ? "bg-[color-mix(in_srgb,var(--color-accent-soft)_60%,transparent)]" : ""
                      }`}
                    >
                      <div style={{ fontSize: "calc(1rem * var(--reading-scale, 1))" }}>
                        <RichContent
                          className="prose lesson-prose max-w-[64ch] [font-size:inherit] leading-[1.75] text-ink-1 select-text"
                          onOpenMedia={setActiveMedia}
                        >
                          {section.markdown}
                        </RichContent>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : displayLessonMarkdown.trim() ? (
              <div style={{ fontSize: "calc(1rem * var(--reading-scale, 1))" }}>
                <RichContent
                  className="prose lesson-prose max-w-[64ch] [font-size:inherit] leading-[1.75] text-ink-1 select-text"
                  onOpenMedia={setActiveMedia}
                >
                  {displayLessonMarkdown}
                </RichContent>
              </div>
            ) : (
              <div className="rounded-card border border-dashed border-strong-line bg-well px-5 py-8 text-center">
                <BookOpen className="mx-auto h-5 w-5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <p className="mt-2.5 font-serif text-[20px] font-medium tracking-[-0.02em] text-ink-1">
                  No lesson yet
                </p>
                <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-5 text-ink-2">
                  Generate a lesson page by page, import a PDF split into
                  pages, or explore this concept with the tutor or visual board
                  first.
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      shouldFollowGeneratedPageRef.current = false;
                      onStartLessonGeneration();
                    }}
                    disabled={isHydrating}
                    className="btn-tactile btn-tactile-primary inline-flex min-h-11 items-center gap-1.5 rounded-control px-3.5 py-2 text-[13px] font-medium disabled:cursor-wait disabled:opacity-50"
                  >
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    Generate lesson
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleImportPdf()}
                    disabled={isHydrating}
                    title="Split a PDF into lesson pages"
                    className="btn-tactile btn-tactile-secondary inline-flex min-h-11 items-center gap-1.5 rounded-control px-3.5 py-2 text-[13px] font-medium text-ink-1 disabled:cursor-wait disabled:opacity-50"
                  >
                    <FileUp className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    Import PDF
                  </button>
                  {onOpenTutor && (
                    <button
                      type="button"
                      onClick={onOpenTutor}
                      className="btn-tactile btn-tactile-secondary inline-flex min-h-11 items-center gap-1.5 rounded-control px-3.5 py-2 text-[13px] font-medium text-ink-1"
                    >
                      <MessageSquare className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      Tutor
                    </button>
                  )}
                  {onOpenVisualBoard && (
                    <button
                      type="button"
                      onClick={() => void openVisualBoard()}
                      disabled={isOpeningVisualBoard}
                      className="btn-tactile btn-tactile-secondary inline-flex min-h-11 items-center gap-1.5 rounded-control px-3.5 py-2 text-[13px] font-medium text-ink-1 disabled:cursor-wait disabled:opacity-50"
                    >
                      <ExcalidrawIcon className="h-3.5 w-3.5 text-ink-2" />
                      Visual board
                    </button>
                  )}
                </div>
              </div>
            )}

            {node.is_hydrated === 1 && !isMorePageSlot && lessonPages.length > 0 && (
              <div className="border-t border-hairline pt-4">
                <button
                  type="button"
                  onClick={() => goToLessonPage(clampedPageIndex + 1)}
                  className="group/next flex min-h-11 w-full items-center justify-between gap-3 rounded-card border border-hairline bg-raised px-3.5 py-2.5 text-left shadow-card transition-[background-color,border-color,box-shadow,transform] duration-200 hover:border-strong-line hover:shadow-card-hover active:scale-[0.995] motion-reduce:transition-none motion-reduce:active:scale-100"
                >
                  <div className="min-w-0">
                    <p className="text-[12px] font-medium text-ink-3">
                      {clampedPageIndex < lessonPages.length - 1
                        ? `Up next · Page ${clampedPageIndex + 2}`
                        : "End of written pages"}
                    </p>
                    <p className="mt-0.5 truncate text-[14px] font-medium text-ink-1">
                      {clampedPageIndex < lessonPages.length - 1
                        ? lessonPages[clampedPageIndex + 1]?.title || `Page ${clampedPageIndex + 2}`
                        : nextOutlinePage?.title
                          ? `Continue: ${nextOutlinePage.title}`
                          : "Add another page or take quiz"}
                    </p>
                  </div>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-ink-3 transition-transform group-hover/next:translate-x-0.5 group-hover/next:text-ink-1 motion-reduce:transform-none"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </button>
              </div>
            )}

            {hasStudyTools && (
              <section
                aria-labelledby="lesson-study-tools-label"
                className="space-y-5 border-t border-hairline pt-4"
              >
                <div className="flex items-center gap-2">
                  <Wrench
                    className="h-3.5 w-3.5 shrink-0 text-ink-3"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <h3
                    id="lesson-study-tools-label"
                    className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-3"
                  >
                    Study tools
                  </h3>
                  <span
                    aria-hidden="true"
                    className="h-px min-w-6 flex-1 bg-hairline"
                  />
                </div>
            {flashcardsEnabled && node.is_hydrated === 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[14px] font-medium text-ink-1">
                    Flashcards
                  </p>
                  <p className="mt-0.5 text-[12px] leading-5 text-ink-3">
                    Create flashcards from this lesson.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onGenerateFlashcards}
                  disabled={
                    isHydrating ||
                    isGeneratingFlashcards ||
                    flashcardCount === null ||
                    flashcardCount > 0
                  }
                  className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 shrink-0 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium text-ink-1 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isGeneratingFlashcards ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  ) : flashcardCount !== null && flashcardCount > 0 ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-ink-2" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  )}
                  {isGeneratingFlashcards
                    ? "Generating…"
                    : flashcardCount === null
                      ? "Checking…"
                      : flashcardCount > 0
                        ? "Flashcards ready"
                        : "Generate flashcards"}
                </button>
                {isGeneratingFlashcards && (
                  <GenerationStatus
                    label="Creating flashcards…"
                    className="w-full px-2.5 py-2"
                  />
                )}
              </div>
            )}

            {node.is_hydrated === 1 && (
            <section
              ref={examplesSectionRef}
              id="lesson-worked-examples"
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold tracking-[-0.015em] text-ink-1">
                  Worked examples
                </h3>
                {!isMorePageSlot && (
                  <button
                    ref={exampleComposerTriggerRef}
                    type="button"
                    onClick={openExampleComposer}
                    disabled={isHydrating || isGeneratingExample}
                    aria-controls="lesson-worked-examples"
                    aria-expanded={isExampleComposerOpen}
                    aria-label={
                      isGeneratingExample
                        ? "Generating worked example"
                        : "Generate a worked example"
                    }
                    className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium text-ink-1 disabled:cursor-wait disabled:opacity-50"
                  >
                    {isGeneratingExample ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                    )}
                    <span>
                      {isGeneratingExample ? "Generating…" : "Generate example"}
                    </span>
                  </button>
                )}
              </div>
              {isExampleComposerOpen && (
                <div className="space-y-3 rounded-card border border-hairline bg-well p-3.5">
                  <label className="block text-[12px] font-medium text-ink-1">
                    What should this example show?
                    <textarea
                      ref={examplePromptRef}
                      value={examplePrompt}
                      onChange={(event) => setExamplePrompt(event.target.value)}
                      placeholder="e.g. A short real-life example, or leave blank"
                      disabled={isGeneratingExample}
                      className="mt-1.5 min-h-16 w-full resize-y rounded-control border border-hairline bg-raised px-3 py-2 text-[13px] font-normal text-ink-1 outline-none focus:border-strong-line"
                    />
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {EXAMPLE_TOOLS.map((tool) => {
                      const selected = exampleTools.includes(tool.id);
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          aria-pressed={selected}
                          disabled={isGeneratingExample}
                          onClick={() =>
                            setExampleTools((current) =>
                              selected
                                ? current.filter((item) => item !== tool.id)
                                : [...current, tool.id]
                            )
                          }
                          className={`min-h-11 shell:min-h-8 rounded-control border px-2.5 py-1.5 text-[12px] font-medium transition ${
                            selected
                              ? "border-accent bg-accent-soft text-accent"
                              : "border-hairline bg-raised text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
                          }`}
                        >
                          {tool.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex justify-end gap-2">
                    {isGeneratingExample ? (
                      <button
                        type="button"
                        onClick={() => exampleAbortRef.current?.abort()}
                        className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center rounded-control px-3 py-1.5 text-[12px] font-medium"
                      >
                        Stop generation
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={closeExampleComposer}
                          className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 items-center rounded-control px-3 py-1.5 text-[12px] font-medium"
                        >
                          Close
                        </button>
                        <button
                          type="button"
                          onClick={() => void generateExample()}
                          className="btn-tactile btn-tactile-primary inline-flex min-h-11 shell:min-h-9 items-center gap-1.5 rounded-control px-3 py-1.5 text-[12px] font-medium"
                        >
                          <Sparkles className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          Generate and add
                        </button>
                      </>
                    )}
                  </div>
                  {streamedExample && (
                    <RichContent
                      className="prose lesson-prose max-w-none border-t border-hairline pt-2 text-[15px] leading-[1.7]"
                      onOpenMedia={setActiveMedia}
                    >
                      {streamedExample}
                    </RichContent>
                  )}
                </div>
              )}
              {examples.map((example) => (
                <article
                  key={example.id}
                  className="rounded-card border border-hairline bg-raised p-4 shadow-card"
                >
                  <div className="mb-3 flex items-start justify-between gap-3 border-b border-hairline pb-2.5">
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-ink-1">
                        {example.user_prompt || "Generated worked example"}
                      </p>
                      <p className="mt-0.5 text-[12px] text-ink-3">
                        {parseExampleTools(example.tools_json)
                          .map((id) => EXAMPLE_TOOLS.find((tool) => tool.id === id)?.label)
                          .filter(Boolean)
                          .join(" · ") || "Automatic example"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <button
                        type="button"
                        aria-label="Copy worked example"
                        title="Copy worked example"
                        onClick={() => void copyExample(example.content_markdown)}
                        className="flex h-11 w-11 shell:h-8 shell:w-8 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                      >
                        <Copy className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="Regenerate worked example"
                        title="Regenerate worked example"
                        disabled={isGeneratingExample}
                        onClick={() => void generateExample(example)}
                        className="flex h-11 w-11 shell:h-8 shell:w-8 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete worked example"
                        title="Delete worked example"
                        onClick={() => setExampleToDelete(example)}
                        className="flex h-11 w-11 shell:h-8 shell:w-8 items-center justify-center rounded-control text-ink-3 hover:bg-[var(--color-danger-soft)] hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <RichContent
                    className="prose lesson-prose max-w-none text-[15px] leading-[1.7] text-ink-1"
                    onOpenMedia={setActiveMedia}
                  >
                    {example.content_markdown}
                  </RichContent>
                </article>
              ))}
            </section>
            )}

            {citations.length > 0 && (
              <div>
                <div className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
                  <FileText className="h-3.5 w-3.5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                  <span>Sources</span>
                </div>
                <ul className="mt-2 space-y-1.5 text-[13px] text-ink-2">
                  {citations.map((citation, idx) => {
                    const linkedCitation = citation.match(
                      /^(.*) — (https:\/\/\S+)$/
                    );
                    return (
                      <li key={idx} className="break-words">
                        ·{" "}
                        {linkedCitation ? (
                          <>
                            {linkedCitation[1]} —{" "}
                            <a
                              href={linkedCitation[2]}
                              target="_blank"
                              rel="noreferrer"
                              className="text-accent underline underline-offset-2"
                            >
                              View source
                            </a>
                          </>
                        ) : (
                          citation
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-[12px] leading-5 text-ink-3">
                  AI-generated. Check important facts. Sources may be incomplete.
                </p>
              </div>
            )}
              </section>
            )}
          </>
        )}
        {isSpeakingLesson && (
          <div
            aria-hidden="true"
            className={lessonPages.length > 0 ? "h-24" : "h-16"}
          />
        )}
        </div>
      </div>

      {isSpeakingLesson && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-40 flex justify-center px-3 transition-[bottom] duration-200 motion-reduce:transition-none ${
            lessonPages.length > 0
              ? "bottom-[calc(6.75rem+env(safe-area-inset-bottom))]"
              : "bottom-[max(0.75rem,env(safe-area-inset-bottom))]"
          }`}
        >
          <div
            role="region"
            aria-label="Lesson audio player"
            className="lesson-audio-player pointer-events-auto flex w-full max-w-md items-center gap-1 rounded-card border border-hairline bg-[color-mix(in_srgb,var(--surface-overlay)_95%,transparent)] p-1 text-ink-1 shadow-overlay backdrop-blur-md motion-safe:transition-[background-color,opacity,box-shadow] motion-safe:duration-200 motion-reduce:transition-none"
          >
            <button
              type="button"
              onClick={() => speakLessonSection(clampedSectionIndex - 1)}
              disabled={clampedSectionIndex <= 0}
              aria-label="Previous lesson section"
              title="Previous section"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-ink-2 motion-safe:transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-30 motion-reduce:transition-none"
            >
              <SkipBack className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1 px-1 text-center">
              <p className="truncate text-[12px] font-medium leading-4 text-ink-1">
                {activeSpeechSection?.label ?? "Reading lesson"}
              </p>
              <p className="font-mono text-[11px] leading-4 tabular-nums text-ink-3">
                {clampedSectionIndex + 1} / {speechSections.length}
              </p>
            </div>
            <button
              type="button"
              onClick={() => speakLessonSection(clampedSectionIndex + 1)}
              disabled={clampedSectionIndex >= speechSections.length - 1}
              aria-label="Next lesson section"
              title="Next section"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control text-ink-2 motion-safe:transition-colors hover:bg-[var(--color-hover)] hover:text-ink-1 disabled:opacity-30 motion-reduce:transition-none"
            >
              <SkipForward className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
            {!isFollowingSpeech && (
              <button
                type="button"
                onClick={() => setIsFollowingSpeech(true)}
                aria-label="Follow along with lesson audio"
                title="Follow along"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent motion-safe:transition-colors hover:bg-accent-btn hover:text-accent-fg motion-reduce:transition-none"
              >
                <LocateFixed className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={stopLessonSpeech}
              aria-label="Stop reading lesson"
              title="Stop reading"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-btn text-accent-fg motion-safe:transition-[filter] hover:brightness-105 motion-reduce:transition-none"
            >
              <Square className="h-3.5 w-3.5 fill-current" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      </div>
      {lessonPages.length > 0 && (
        <>
        <footer
          aria-label="Lesson controls"
          className="absolute inset-x-0 bottom-0 z-30 border-t border-hairline bg-[color-mix(in_srgb,var(--surface-canvas)_96%,transparent)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md sm:px-5 sm:pb-2.5"
        >
          {/* Floating XP toast so pagination never jumps */}
          {!isCalmMode && xpToast && (
            <div
              className="animate-xp-float-up pointer-events-none absolute -top-8 left-4 inline-flex items-center rounded-control border border-[color-mix(in_srgb,var(--color-accent)_45%,var(--border-hairline))] bg-overlay px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-accent shadow-overlay"
              aria-live="polite"
            >
              {xpToast}
            </div>
          )}

          {/* Segmented clickable page progress bar (desktop) + slim non-interactive bar (mobile) */}
          <div className="mb-1.5 h-1 w-full overflow-hidden rounded-full bg-hairline shell:hidden" aria-hidden="true">
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-200"
              style={{ width: `${Math.round(((clampedPageIndex + 1) / Math.max(1, pageCount)) * 100)}%` }}
            />
          </div>
          <div
            className="mb-1 hidden items-center gap-1 shell:flex"
            role="group"
            aria-label="Jump to lesson page"
          >
            {lessonPages.map((page, index) => {
              const isCurrent = index === clampedPageIndex;
              const isVisited = index < clampedPageIndex;
              return (
                <button
                  key={`${page.node_id}-${page.page_index}`}
                  type="button"
                  onClick={() => goToLessonPage(index)}
                  title={`Page ${index + 1}: ${page.title}`}
                  aria-label={`Go to page ${index + 1}: ${page.title}`}
                  aria-current={isCurrent ? "page" : undefined}
                  className="group/seg flex min-h-[24px] flex-1 items-center py-1.5 hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
                >
                  <span
                    className={`block h-1 w-full rounded-full transition-colors duration-200 motion-reduce:transition-none ${
                      isCurrent
                        ? "bg-accent"
                        : isVisited
                          ? "bg-[color-mix(in_srgb,var(--color-accent)_48%,var(--border-hairline))]"
                          : "bg-[color-mix(in_srgb,var(--border-strong)_65%,transparent)] group-hover/seg:bg-strong-line"
                    }`}
                  />
                </button>
              );
            })}
            {canShowMorePageSlot && (
              <button
                type="button"
                onClick={() => goToLessonPage(lessonPages.length)}
                title={nextOutlinePage?.title ? `Generate: ${nextOutlinePage.title}` : "Add another page"}
                aria-label="Add another lesson page"
                aria-current={isMorePageSlot ? "page" : undefined}
                className="group/seg flex min-h-[24px] w-7 shrink-0 items-center py-1.5 hover:bg-transparent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]"
              >
                <span
                  aria-hidden="true"
                  className={`block h-1 w-full rounded-full border border-dashed transition-colors ${
                    isMorePageSlot
                      ? "border-accent"
                      : "border-strong-line group-hover/seg:border-accent"
                  }`}
                />
              </button>
            )}
          </div>

          <div
            className={`flex items-center gap-2 ${
              node.is_hydrated === 1 ? "justify-between" : "justify-center"
            }`}
          >
            {/* Left: Prev | 1 / N (outline toggle) | Next */}
            <div
              role="group"
              aria-label="Lesson pages"
              className="inline-flex min-w-0 shrink-0 items-center gap-0.5 rounded-control border border-hairline bg-well p-0.5"
            >
              <button
                type="button"
                onClick={() => goToLessonPage(clampedPageIndex - 1)}
                disabled={clampedPageIndex <= 0}
                aria-label="Previous lesson page"
                title="Previous page (Left arrow)"
                className="flex min-h-11 w-11 shrink-0 items-center justify-center rounded-xs text-ink-1 transition-colors hover:bg-raised disabled:opacity-35 motion-reduce:transition-none shell:min-h-8 shell:w-8"
              >
                <ChevronLeft className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </button>
              <div ref={outlineContainerRef} className="relative shrink-0">
                <button
                  ref={outlineTriggerRef}
                  type="button"
                  onClick={() => {
                    if (outlinePages.length > 0) {
                      setIsOutlineOpen((open) => !open);
                    }
                  }}
                  aria-expanded={outlinePages.length > 0 ? isOutlineOpen : undefined}
                  aria-controls={isOutlineOpen ? "lesson-outline" : undefined}
                  title={activePage?.title ? `${activePage.title} — click for outline` : "Lesson outline"}
                  className="flex min-h-11 shell:min-h-8 min-w-[3.25rem] items-center justify-center gap-1 rounded-xs px-2 text-center transition-colors hover:bg-raised motion-reduce:transition-none"
                >
                  <span
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="font-mono text-[12px] font-medium leading-none tabular-nums text-ink-1"
                  >
                    {isMorePageSlot ? "+" : `${clampedPageIndex + 1} / ${pageCount}`}
                    {isMorePageSlot ? (
                      <span className="sr-only"> (next page not written yet)</span>
                    ) : null}
                  </span>
                  {outlinePages.length > 0 && (
                    <>
                      <span className="sr-only"> — toggle lesson outline</span>
                      <ChevronDown
                        className={`h-3 w-3 shrink-0 text-ink-3 transition-transform duration-150 motion-reduce:transition-none ${
                          isOutlineOpen ? "rotate-180" : ""
                        }`}
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    </>
                  )}
                </button>
                {isOutlineOpen && outlinePages.length > 0 && (
                  <div
                    id="lesson-outline"
                    role="group"
                    aria-label="Lesson outline"
                    className="absolute bottom-full left-0 z-40 mb-2 max-h-[min(16rem,50dvh)] w-64 max-w-[calc(100vw-4rem)] overflow-y-auto rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
                  >
                    <p className="px-2 py-1.5 text-[12px] leading-4 text-ink-3">
                      {outlineSummary || "Lesson outline"}
                    </p>
                    {outlinePages.map((outlinePage, index) => (
                      <button
                        key={`${outlinePage.title}-${index}`}
                        type="button"
                        onClick={() => {
                          goToLessonPage(index);
                          setIsOutlineOpen(false);
                          outlineTriggerRef.current?.focus({
                            preventScroll: true,
                          });
                        }}
                        aria-current={
                          index === clampedPageIndex ? "page" : undefined
                        }
                        title={outlinePage.summary || undefined}
                        className={`flex min-h-11 shell:min-h-8 w-full items-center gap-2 rounded-control px-2 py-1.5 text-left text-[12px] motion-safe:transition-colors ${
                          index === clampedPageIndex
                            ? "bg-accent-soft text-accent font-medium"
                            : "text-ink-1 hover:bg-[var(--color-hover)]"
                        } motion-reduce:transition-none`}
                      >
                        <span className="w-4 shrink-0 font-mono text-[11px] tabular-nums text-ink-3">
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {outlinePage.title}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => goToLessonPage(clampedPageIndex + 1)}
                disabled={clampedPageIndex >= lastSelectablePageIndex}
                aria-label={
                  clampedPageIndex === lessonPages.length - 1 &&
                  canShowMorePageSlot
                    ? "Continue lesson"
                    : "Next lesson page"
                }
                title={
                  clampedPageIndex === lessonPages.length - 1 &&
                  canShowMorePageSlot
                    ? "Continue lesson (Right arrow)"
                    : "Next page (Right arrow)"
                }
                className="flex min-h-11 w-11 shrink-0 items-center justify-center rounded-xs text-ink-1 transition-colors hover:bg-raised disabled:opacity-35 motion-reduce:transition-none shell:min-h-8 shell:w-8"
              >
                <ChevronRight className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              </button>
            </div>

            {/* Right: Quiz & Complete/Master CTAs */}
            {node.is_hydrated === 1 && (
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    awardActivePageXp();
                    onStartDiagnostic(node.id);
                  }}
                  disabled={isHydrating || !isQuizAvailabilityLoaded}
                  aria-label={
                    !isQuizAvailabilityLoaded
                      ? "Checking quiz availability"
                      : hasSavedQuiz
                        ? "Take quiz"
                        : "Make quiz"
                  }
                  title={
                    !isQuizAvailabilityLoaded
                      ? "Checking quiz availability"
                      : hasSavedQuiz
                        ? "Take quiz"
                        : "Make quiz"
                  }
                  className="btn-tactile btn-tactile-primary inline-flex min-h-11 shell:min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-3 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-wait disabled:opacity-50"
                >
                  <ClipboardCheck
                    className="h-3.5 w-3.5 shrink-0"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <span className="shell:hidden">Quiz</span>
                  <span className="hidden shell:inline">
                    {hasSavedQuiz ? "Quiz" : "Make quiz"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    awardActivePageXp();
                    onRequestCompletion(node.id);
                  }}
                  disabled={isHydrating || node.status === "mastered"}
                  aria-label={
                    node.status === "mastered"
                      ? "Mastered"
                      : "Complete and unlock next"
                  }
                  title={
                    node.status === "mastered"
                      ? "Mastered"
                      : "Complete and unlock next"
                  }
                  className="btn-tactile btn-tactile-secondary inline-flex min-h-11 shell:min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-control px-2.5 text-[12px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-default disabled:text-success shell:px-3"
                >
                  <CheckCircle2
                    className={`h-3.5 w-3.5 shrink-0 ${
                      node.status === "mastered"
                        ? "text-success"
                        : "text-ink-3"
                    }`}
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  <span className="shell:hidden">
                    {node.status === "mastered" ? "Done" : "Done"}
                  </span>
                  <span className="hidden shell:inline">
                    {node.status === "mastered" ? "Mastered" : "Complete"}
                  </span>
                </button>
              </div>
            )}
          </div>
        </footer>
        </>
      )}
      {activeMedia && (
        <LessonMediaViewer
          media={activeMedia}
          onClose={() => setActiveMedia(null)}
        />
      )}
      {isOpen && exampleToDelete && (
        <ConfirmDeleteModal
          title="Delete worked example?"
          itemName={exampleToDelete.user_prompt || "Generated worked example"}
          description="Only this saved worked example will be removed. The concept, lesson, and other worked examples will remain."
          impactItems={[
            {
              label: "Other linked data",
              value: "None affected",
            },
          ]}
          onCancel={() => setExampleToDelete(null)}
          onConfirm={removeExample}
          onError={(error) =>
            onToast(error instanceof Error ? error.message : String(error))
          }
        />
      )}
    </aside>
  );
}




