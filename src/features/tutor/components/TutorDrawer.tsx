import {
  useCallback,
  useEffect,
  useLayoutEffect,
  memo,
  useRef,
  useState,
  type FormEvent,
  type TransitionEvent,
} from "react";
import { scrollWithinContainer } from "../../../utils/scrollWithinContainer";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CalendarDays,
  Check,
  Database,
  FolderPlus,
  GitBranch,
  GraduationCap,
  HelpCircle,
  History,
  Layers,
  Lightbulb,
  LoaderCircle,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  MoreHorizontal,
  PanelRightClose,
  Pencil,
  Plus,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  speakWithAppVoice,
  startDictation,
  stopSpeaking,
} from "../../../utils/speech";
import {
  getComposerKeyboardInset,
  getKeyboardViewportOverlap,
} from "../../../utils/keyboardInset";
import {
  getMotionDuration,
  shouldReduceMotion,
} from "../../../utils/motionProfile";
import {
  askGroundedTutor,
  summarizeTutorThread,
} from "../../../ai/curriculumService";
import { generateCalendarStudyPlan } from "../../../ai/calendarPlanService";
import { AnimatedPresence } from "../../../shared/layout/AnimatedPresence";
import {
  clearTutorThreadMessages,
  countTutorThreadMessages,
  createTutorThread,
  createTutorThreadTitle,
  deleteTutorThread,
  insertTutorMessage,
  listTutorThreads,
  loadTutorMessagePage,
  renameTutorThread,
  updateTutorMessage,
  updateTutorThread,
  type TutorLessonContext,
  type TutorMessage,
  type TutorMessageCursor,
  type TutorThread,
} from "../../../db/repositories/tutorRepo";
import type { GraphNode } from "../../../types/domain";
import { RichContent } from "../../../shared/ui/RichContent";
import { ToggleSwitch } from "../../../shared/ui/ToggleSwitch";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { GenerationStatus } from "../../../shared/ui/GenerationStatus";
import type { TutorPayload } from "../../../ai/tokenOptimizer";
import { ConfirmDeleteModal } from "../../../shared/layout/ConfirmDeleteModal";
import { parseStudyPlanResponse } from "../../../calendar/studyPlan";
import type { CalendarEventInput } from "../../../calendar/types";
import { bulkCreateCalendarEvents } from "../../../db/repositories/calendarRepo";

export type TutorSlashAction =
  | "new_workspace"
  | "new_curriculum"
  | "start_quiz"
  | "open_flashcards"
  | "open_vault";

export interface TutorCommandRequest {
  requestId: number;
  action: "new_chat" | "open_thread" | "set_expanded" | "ask_prompt";
  threadId?: string;
  expanded?: boolean;
  prompt?: string;
  lessonNodeId?: string | null;
}

interface TutorDrawerProps {
  isOpen: boolean;
  activeLesson: GraphNode | null;
  activeNodeTitle?: string;
  dashboardContext?: string | null;
  userProfile?: { name?: string; focus?: string; learningLevel?: string } | null;
  workspaceId: string | null;
  studyCalendarEnabled?: boolean;
  flashcardsEnabled?: boolean;
  calendarWorkspaces?: {
    id: string;
    title: string;
    unmasteredCount: number;
  }[];
  commandRequest?: TutorCommandRequest | null;
  onCommandHandled?: (requestId: number) => void;
  onThreadsUpdated?: () => void;
  onSlashAction?: (action: TutorSlashAction, arg?: string) => void;
  onPanelReady: () => void;
  onClose: () => void;
  onToast: (message: string | null) => void;
}

interface ThreadGroup {
  title: string;
  threads: TutorThread[];
}

type TutorDeleteConfirmation =
  | {
      kind: "thread";
      thread: TutorThread;
      messageCount: number;
    }
  | {
      kind: "history";
      threadId: string;
      threadTitle: string;
      messageCount: number;
    };

interface TutorChatSettings {
  interactionStyle: "tutor" | "assistant";
  askFollowUpQuestions: boolean;
  preferConciseReplies: boolean;
}

interface StudyPlanEdit {
  title?: string;
  dueDate?: string;
}

interface StudyPlanPreviewState {
  summary: string;
  baseEvents: CalendarEventInput[];
  events: CalendarEventInput[];
  selectedIndexes: number[];
  edits: StudyPlanEdit[];
  addedCount: number | null;
}

const STUDY_PLAN_MARKER = "\n<!--noesis-study-plan:v1:";

function visibleTutorContent(content: string): string {
  const markerIndex = content.lastIndexOf(STUDY_PLAN_MARKER);
  return markerIndex < 0 ? content : content.slice(0, markerIndex).trimEnd();
}

function serializeStudyPlanContent(state: StudyPlanPreviewState): string {
  const persisted = {
    summary: state.summary,
    events: state.baseEvents,
    selectedIndexes: state.selectedIndexes,
    edits: state.edits,
    addedCount: state.addedCount,
  };
  return `${state.summary}${STUDY_PLAN_MARKER}${encodeURIComponent(
    JSON.stringify(persisted)
  )}-->`;
}

function readStudyPlanPreview(
  content: string,
  workspaceIds: readonly string[]
): StudyPlanPreviewState | null {
  const markerIndex = content.lastIndexOf(STUDY_PLAN_MARKER);
  if (markerIndex < 0 || !content.endsWith("-->")) return null;

  try {
    const encoded = content.slice(
      markerIndex + STUDY_PLAN_MARKER.length,
      -3
    );
    const stored: unknown = JSON.parse(decodeURIComponent(encoded));
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
      return null;
    }
    const value = stored as Record<string, unknown>;
    if (
      typeof value.summary !== "string" ||
      !Array.isArray(value.events) ||
      !Array.isArray(value.selectedIndexes) ||
      !Array.isArray(value.edits) ||
      (value.addedCount !== null &&
        (!Number.isInteger(value.addedCount) ||
          Number(value.addedCount) < 1 ||
          Number(value.addedCount) > value.events.length))
    ) {
      return null;
    }

    const parsed = parseStudyPlanResponse(
      JSON.stringify({ summary: value.summary, events: value.events }),
      { workspaceIds }
    );
    const storedEdits = value.edits as unknown[];
    const edits = parsed.events.map((_, index): StudyPlanEdit => {
      const edit = storedEdits[index];
      if (!edit || typeof edit !== "object" || Array.isArray(edit)) return {};
      const record = edit as Record<string, unknown>;
      return {
        ...(typeof record.title === "string" ? { title: record.title } : {}),
        ...(typeof record.dueDate === "string"
          ? { dueDate: record.dueDate }
          : {}),
      };
    });
    const events = parsed.events.map((event, index) => ({
      ...event,
      ...edits[index],
    }));

    return {
      summary: parsed.summary,
      baseEvents: parsed.events,
      events,
      selectedIndexes: [
        ...new Set(
          value.selectedIndexes.filter(
            (index): index is number =>
              Number.isInteger(index) && index >= 0 && index < events.length
          )
        ),
      ],
      edits,
      addedCount:
        typeof value.addedCount === "number" ? value.addedCount : null,
    };
  } catch {
    return null;
  }
}

function localIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;
}

const TUTOR_SETTINGS_KEY = "noesis.tutor-chat-settings.v1";
const TUTOR_TELEMETRY_KEY = "noesis.showTutorTelemetry";

function shouldShowTutorTelemetry(): boolean {
  try {
    return localStorage.getItem(TUTOR_TELEMETRY_KEY) === "true";
  } catch {
    return false;
  }
}
const DEFAULT_TUTOR_SETTINGS: TutorChatSettings = {
  interactionStyle: "tutor",
  askFollowUpQuestions: true,
  preferConciseReplies: false,
};

function loadTutorChatSettings(): TutorChatSettings {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(TUTOR_SETTINGS_KEY) ?? "null"
    );
    if (!saved || typeof saved !== "object") return DEFAULT_TUTOR_SETTINGS;
    const settings = saved as Partial<TutorChatSettings>;
    return {
      interactionStyle:
        settings.interactionStyle === "assistant" ? "assistant" : "tutor",
      askFollowUpQuestions:
        typeof settings.askFollowUpQuestions === "boolean"
          ? settings.askFollowUpQuestions
          : DEFAULT_TUTOR_SETTINGS.askFollowUpQuestions,
      preferConciseReplies:
        typeof settings.preferConciseReplies === "boolean"
          ? settings.preferConciseReplies
          : DEFAULT_TUTOR_SETTINGS.preferConciseReplies,
    };
  } catch {
    return DEFAULT_TUTOR_SETTINGS;
  }
}

function toLessonContext(node: GraphNode): TutorLessonContext {
  return {
    id: node.id,
    title: node.title,
    summaryHint: node.summary_hint,
    layerIndex: node.layer_index,
    lessonMarkdown: node.lesson_markdown,
  };
}

function groupThreads(threads: TutorThread[]): ThreadGroup[] {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const previousWeekStart = new Date(todayStart);
  previousWeekStart.setDate(previousWeekStart.getDate() - 7);

  const groups: Record<"Today" | "Previous 7 days" | "Older", TutorThread[]> = {
    Today: [],
    "Previous 7 days": [],
    Older: [],
  };

  for (const thread of threads) {
    if (thread.updated_at >= todayStart.getTime()) {
      groups.Today.push(thread);
    } else if (thread.updated_at >= previousWeekStart.getTime()) {
      groups["Previous 7 days"].push(thread);
    } else {
      groups.Older.push(thread);
    }
  }

  return Object.entries(groups)
    .map(([title, groupedThreads]) => ({ title, threads: groupedThreads }))
    .filter((group) => group.threads.length > 0);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const TutorMessageBubble = memo(function TutorMessageBubble({
  message,
  isFirst = false,
  isActiveStream,
  streamStage,
  isSpeaking,
  isExpanded = false,
  studyCalendarEnabled,
  studyPlanWorkspaceIds,
  isAddingStudyPlan,
  onToggleSpeak,
  onUpdateStudyPlan,
  onAddStudyPlan,
}: {
  message: TutorMessage;
  isFirst?: boolean;
  isActiveStream: boolean;
  streamStage?: "gathering_context" | "thinking" | null;
  isSpeaking: boolean;
  isExpanded?: boolean;
  studyCalendarEnabled: boolean;
  studyPlanWorkspaceIds: readonly string[];
  isAddingStudyPlan: boolean;
  onToggleSpeak: (message: TutorMessage) => void;
  onUpdateStudyPlan: (
    message: TutorMessage,
    state: StudyPlanPreviewState
  ) => void;
  onAddStudyPlan: (
    message: TutorMessage,
    state: StudyPlanPreviewState
  ) => void;
}) {
  const plan =
    studyCalendarEnabled && message.role === "assistant"
      ? readStudyPlanPreview(message.content, studyPlanWorkspaceIds)
      : null;
  const isUser = message.role === "user";
  const rowClass = `${isFirst ? "" : "border-t border-hairline pt-4"} ${
    isExpanded ? "mb-5" : "mb-4"
  } min-w-0 max-w-full break-words [overflow-wrap:anywhere]`;
  return (
    <div className={rowClass}>
      <div className="mb-1.5 flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink-3">
          {!isUser && (
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent"
            />
          )}
          {isUser ? "You" : "Tutor"}
        </span>
      </div>
      <div
        className={
          isUser
            ? `rounded-card border border-hairline bg-well px-3.5 py-2.5 text-ink-1 ${
                isExpanded ? "text-[14px] leading-[1.6]" : "text-[13px] leading-[1.55]"
              }`
            : `min-w-0 text-ink-1 ${
                isExpanded ? "text-[14px] leading-[1.65]" : "text-[13px] leading-[1.6]"
              }`
        }
      >
      <div className="prose lesson-prose max-w-none break-words [overflow-wrap:anywhere] select-text [font-size:inherit] [line-height:inherit]">
        {message.content ? (
          <RichContent>{visibleTutorContent(message.content)}</RichContent>
        ) : message.role === "assistant" && isActiveStream ? (
          <GenerationStatus
            label={
              streamStage === "gathering_context"
                ? "Gathering context…"
                : streamStage === "thinking"
                  ? "Thinking…"
                  : "Writing…"
            }
            className="my-1 px-2.5 py-2"
          />
        ) : null}
        {message.role === "assistant" &&
          isActiveStream &&
          message.content && (
            <span className="ml-1 inline-block h-3 w-1 bg-accent opacity-75 align-middle" />
          )}
      </div>
      {plan && (
        <section
          aria-label="Study calendar preview"
          className="mt-3 rounded-card border border-hairline bg-raised p-3 shadow-card"
        >
          <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-medium text-ink-1">
            <CalendarDays className="h-3.5 w-3.5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            Study calendar plan
          </h4>
          <div className="divide-y divide-hairline border-t border-hairline">
            {plan.events.map((planEvent, index) => {
              const isSelected = plan.selectedIndexes.includes(index);
              return (
                <div
                  key={`${message.id}-plan-${index}`}
                  className="flex items-start gap-2.5 py-2.5"
                >
                  <label className="-ml-1 flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center shell:min-h-8 shell:min-w-8">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={plan.addedCount !== null || isAddingStudyPlan}
                      onChange={(event) =>
                        onUpdateStudyPlan(message, {
                          ...plan,
                          selectedIndexes: event.target.checked
                            ? [...plan.selectedIndexes, index]
                            : plan.selectedIndexes.filter(
                                (selectedIndex) => selectedIndex !== index
                              ),
                        })
                      }
                      aria-label={`Select ${planEvent.title}`}
                      className="h-5 w-5 accent-[var(--color-accent)]"
                    />
                  </label>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <input
                      type="text"
                      value={planEvent.title}
                      maxLength={160}
                      disabled={plan.addedCount !== null || isAddingStudyPlan}
                      onChange={(event) => {
                        const edits = [...plan.edits];
                        edits[index] = {
                          ...edits[index],
                          title: event.target.value,
                        };
                        onUpdateStudyPlan(message, {
                          ...plan,
                          events: plan.events.map((item, eventIndex) =>
                            eventIndex === index
                              ? { ...item, title: event.target.value }
                              : item
                          ),
                          edits,
                        });
                      }}
                      aria-label={`Event ${index + 1} title`}
                      className="min-h-11 w-full rounded-control border border-hairline bg-well px-2.5 py-1 text-[12px] font-medium text-ink-1 outline-none focus:border-strong-line disabled:opacity-70 shell:min-h-8"
                    />
                    <input
                      type="date"
                      value={planEvent.dueDate}
                      disabled={plan.addedCount !== null || isAddingStudyPlan}
                      onChange={(event) => {
                        const edits = [...plan.edits];
                        edits[index] = {
                          ...edits[index],
                          dueDate: event.target.value,
                        };
                        onUpdateStudyPlan(message, {
                          ...plan,
                          events: plan.events.map((item, eventIndex) =>
                            eventIndex === index
                              ? { ...item, dueDate: event.target.value }
                              : item
                          ),
                          edits,
                        });
                      }}
                      aria-label={`Event ${index + 1} date`}
                      className="min-h-11 rounded-control border border-hairline bg-well px-2 py-1 font-mono text-[11px] text-ink-2 outline-none focus:border-strong-line disabled:opacity-70 shell:min-h-8"
                    />
                  </div>
                </div>
              );
            })}
          </div>
          {plan.addedCount !== null ? (
            <p className="mt-2 border-t border-hairline pt-2 text-[12px] font-medium text-success" role="status">
              Added {plan.addedCount} {plan.addedCount === 1 ? "event" : "events"}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onAddStudyPlan(message, plan)}
              disabled={!plan.selectedIndexes.length || isAddingStudyPlan}
              className="btn-tactile btn-tactile-primary mt-2 min-h-11 rounded-control px-3 py-1.5 text-[12px] font-medium disabled:cursor-not-allowed disabled:opacity-50 shell:min-h-9"
            >
              {isAddingStudyPlan
                ? "Adding…"
                : "Add selected to calendar"}
            </button>
          )}
        </section>
      )}
      {message.citations.length > 0 && (
        <p className="mt-2.5 border-t border-hairline pt-2 text-[12px] text-ink-3">
          Sources: {message.citations.join(", ")}
        </p>
      )}
      {message.role === "assistant" && !isActiveStream && message.content && (
        <div className="mt-1.5 flex justify-end">
          <button
            type="button"
            onClick={() => onToggleSpeak(message)}
            aria-label={isSpeaking ? "Stop reading message" : "Read message aloud"}
            title={isSpeaking ? "Stop reading" : "Read aloud"}
            className={`inline-flex items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium transition ${
              isSpeaking
                ? "bg-accent-soft text-accent"
                : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
            }`}
          >
            {isSpeaking ? (
              <VolumeX className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            )}
            <span>{isSpeaking ? "Stop" : "Listen"}</span>
          </button>
        </div>
      )}
      </div>
      {message.attached_lesson_title && (
        <span className="mt-1.5 inline-flex min-w-0 max-w-full items-center gap-1 text-[11px] text-ink-4">
          <BookOpen className="h-3 w-3 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          <span className="truncate">{message.attached_lesson_title}</span>
        </span>
      )}
    </div>
  );
});

export function TutorDrawer({
  isOpen,
  activeLesson,
  activeNodeTitle,
  dashboardContext,
  userProfile,
  workspaceId,
  studyCalendarEnabled = false,
  flashcardsEnabled = true,
  calendarWorkspaces = [],
  commandRequest,
  onCommandHandled,
  onThreadsUpdated,
  onSlashAction,
  onPanelReady,
  onClose,
  onToast,
}: TutorDrawerProps) {
  const [isRendered, setIsRendered] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [draft, setDraft] = useState("");
  const [threads, setThreads] = useState<TutorThread[]>([]);
  const [deleteConfirmation, setDeleteConfirmation] =
    useState<TutorDeleteConfirmation | null>(null);
  const [preparingDeleteThreadId, setPreparingDeleteThreadId] = useState<
    string | null
  >(null);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TutorMessage[]>([]);
  const [attachedLesson, setAttachedLesson] =
    useState<TutorLessonContext | null>(null);
  const [isLoadingThread, setIsLoadingThread] = useState(false);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextCursor, setNextCursor] = useState<TutorMessageCursor | null>(
    null
  );
  const [sendingThreadId, setSendingThreadId] = useState<string | null>(null);
  const [tutorStreamStage, setTutorStreamStage] = useState<
    "gathering_context" | "thinking" | null
  >(null);
  const [payloadMetrics, setPayloadMetrics] = useState<
    Pick<TutorPayload, "totalTokens" | "savedPercent"> | null
  >(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isActionsMenuOpen, setIsActionsMenuOpen] = useState(false);
  const [showTutorTelemetry, setShowTutorTelemetry] = useState(
    shouldShowTutorTelemetry
  );
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(
    null
  );
  const [addingStudyPlanMessageId, setAddingStudyPlanMessageId] = useState<
    string | null
  >(null);
  const [isListening, setIsListening] = useState(false);
  const stopDictationRef = useRef<(() => void) | null>(null);
  const [chatSettings, setChatSettings] = useState(loadTutorChatSettings);
  const [renamingThreadId, setRenamingThreadId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const controllerRef = useRef<AbortController | null>(null);
  const popoverContainerRef = useRef<HTMLDivElement>(null);
  const activeThreadIdRef = useRef<string | null>(null);
  const skipLoadThreadRef = useRef<string | null>(null);
  const skipAutoSelectThreadRef = useRef(false);
  const wasOpenRef = useRef(false);
  const detachedLessonIdsRef = useRef<Set<string>>(new Set());
  const preserveAutoAttachRef = useRef<TutorLessonContext | null>(null);
  const threadLoadGenerationRef = useRef(0);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const composerContainerRef = useRef<HTMLDivElement>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [isDockedKeyboardVisible, setIsDockedKeyboardVisible] = useState(false);
  const keyboardInsetRef = useRef(0);
  const fullViewportBottomRef = useRef(0);
  const slashItemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const enterFramesRef = useRef<number[]>([]);
  const enterFallbackRef = useRef<number | null>(null);
  const exitTimerRef = useRef<number | null>(null);

  useLayoutEffect(() => {
    const composer = composerRef.current;
    if (!composer) return;

    const maxHeight = 124;
    composer.style.height = "auto";
    composer.style.height = `${Math.min(composer.scrollHeight, maxHeight)}px`;
    composer.style.overflowY =
      composer.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [draft, isRendered]);
  const isLoadingOlderRef = useRef(false);
  const shouldStickToBottomRef = useRef(true);
  const forceScrollToBottomRef = useRef(false);
  const isPrependingMessagesRef = useRef(false);
  const pendingScrollAnchorRef = useRef<{
    height: number;
    top: number;
  } | null>(null);
  const onPanelReadyRef = useRef(onPanelReady);
  onPanelReadyRef.current = onPanelReady;

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!isOpen || !viewport) {
      keyboardInsetRef.current = 0;
      setKeyboardInset(0);
      setIsDockedKeyboardVisible(false);
      return;
    }

    fullViewportBottomRef.current = Math.max(
      viewport.offsetTop + viewport.height,
      window.innerHeight,
      document.documentElement.clientHeight
    );

    const updateKeyboardInset = (resetViewportBaseline = false) => {
      const composerFocused =
        document.activeElement === composerRef.current;
      const currentInset = keyboardInsetRef.current;
      const layoutViewportHeight = document.documentElement.clientHeight;
      const viewportBottom = viewport.offsetTop + viewport.height;
      if (resetViewportBaseline && !composerFocused) {
        fullViewportBottomRef.current = Math.max(
          viewportBottom,
          window.innerHeight,
          layoutViewportHeight
        );
      }
      const keyboardOverlap = getKeyboardViewportOverlap(
        viewport.offsetTop,
        viewport.height,
        fullViewportBottomRef.current
      );
      setIsDockedKeyboardVisible(
        composerFocused && keyboardOverlap > 0
      );
      const composerBottom =
        composerContainerRef.current?.getBoundingClientRect().bottom;
      const roundedInset = composerFocused
        ? getComposerKeyboardInset(
            composerBottom ?? document.documentElement.clientHeight,
            currentInset,
            viewport.offsetTop,
            viewport.height,
            layoutViewportHeight
          )
        : 0;
      if (roundedInset !== currentInset) {
        keyboardInsetRef.current = roundedInset;
        setKeyboardInset(roundedInset);
      }
    };

    const handleViewportChange = () => updateKeyboardInset();
    const handleWindowResize = () => updateKeyboardInset(true);
    viewport.addEventListener("resize", handleViewportChange);
    viewport.addEventListener("scroll", handleViewportChange);
    window.addEventListener("resize", handleWindowResize);
    document.addEventListener("focusin", handleViewportChange);
    document.addEventListener("focusout", handleViewportChange);
    updateKeyboardInset();

    return () => {
      viewport.removeEventListener("resize", handleViewportChange);
      viewport.removeEventListener("scroll", handleViewportChange);
      window.removeEventListener("resize", handleWindowResize);
      document.removeEventListener("focusin", handleViewportChange);
      document.removeEventListener("focusout", handleViewportChange);
    };
  }, [isOpen]);

  const isSending = Boolean(
    activeThreadId && sendingThreadId === activeThreadId
  );
  const [slashMenuIndex, setSlashMenuIndex] = useState(0);
  const slashCommands = [
    ...(onSlashAction
      ? [
          {
            command: "/study-space",
            takesArg: true,
            description: "Create a new study space (optional topic)",
            icon: FolderPlus,
          },
          {
            command: "/curriculum",
            takesArg: false,
            description: "Create a new curriculum map",
            icon: GitBranch,
          },
        ]
      : []),
    ...(studyCalendarEnabled
      ? [
          {
            command: "/plan",
            takesArg: true,
            description: "Create a study calendar plan",
            icon: CalendarDays,
          },
        ]
      : []),
    ...(onSlashAction
      ? [
          {
            command: "/quiz",
            takesArg: false,
            description: "Open or generate a quiz for the active lesson",
            icon: GraduationCap,
          },
          ...(flashcardsEnabled
            ? [
                {
                  command: "/flashcards",
                  takesArg: false,
                  description: "Open the flashcard review queue",
                  icon: Layers,
                },
              ]
            : []),
          {
            command: "/vault",
            takesArg: false,
            description: "Open documents",
            icon: Database,
          },
        ]
      : []),
    {
      command: "/clear",
      takesArg: false,
      description: "Clear the current tutor chat",
      icon: Trash2,
    },
  ];
  const slashTokenMatch = draft.trimStart().match(/^\/[a-z]*$/i);
  const filteredSlashCommands = slashTokenMatch
    ? slashCommands.filter((item) =>
        item.command.startsWith(slashTokenMatch[0].toLowerCase())
      )
    : [];
  const isSlashAutocompleteOpen = filteredSlashCommands.length > 0;
  const clampedSlashMenuIndex = Math.min(
    slashMenuIndex,
    Math.max(0, filteredSlashCommands.length - 1)
  );

  useEffect(() => {
    if (!isSlashAutocompleteOpen) return;
    scrollWithinContainer(slashItemRefs.current[clampedSlashMenuIndex], {
      block: "nearest",
    });
  }, [isSlashAutocompleteOpen, clampedSlashMenuIndex]);

  const updateChatSettings = (settings: TutorChatSettings) => {
    setChatSettings(settings);
    try {
      localStorage.setItem(TUTOR_SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      onToast(`Unable to save tutor settings: ${errorMessage(error)}`);
    }
  };

  const setCurrentThread = (threadId: string | null) => {
    activeThreadIdRef.current = threadId;
    setActiveThreadId(threadId);
  };

  useEffect(() => {
    onPanelReadyRef.current();
  }, []);

  useEffect(() => {
    if (isOpen) {
      setShowTutorTelemetry(shouldShowTutorTelemetry());
      return;
    }
    preserveAutoAttachRef.current = null;
    setDeleteConfirmation(null);
    setIsActionsMenuOpen(false);
    setIsHistoryOpen(false);
    stopSpeaking();
    setSpeakingMessageId(null);
    stopDictationRef.current?.();
    stopDictationRef.current = null;
    setIsListening(false);
  }, [isOpen]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    if (
      isOpen &&
      !wasOpen &&
      activeLesson &&
      !detachedLessonIdsRef.current.has(activeLesson.id)
    ) {
      const lessonContext = toLessonContext(activeLesson);
      preserveAutoAttachRef.current = lessonContext;
      setAttachedLesson(lessonContext);
    }
  }, [isOpen, activeLesson]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      stopDictationRef.current?.();
    };
  }, []);

  const toggleSpeakMessage = useCallback(
    (message: TutorMessage) => {
      if (speakingMessageId === message.id) {
        stopSpeaking();
        setSpeakingMessageId(null);
        return;
      }
      speakWithAppVoice(visibleTutorContent(message.content), {
        onStart: () => setSpeakingMessageId(message.id),
        onEnd: () =>
          setSpeakingMessageId((current) =>
            current === message.id ? null : current
          ),
        onError: (msg) => {
          setSpeakingMessageId(null);
          onToast(msg);
        },
      });
    },
    [onToast, speakingMessageId]
  );

  const studyPlanWorkspaceIds = calendarWorkspaces.map(
    (workspace) => workspace.id
  );

  const updateStudyPlanPreview = useCallback(
    async (message: TutorMessage, state: StudyPlanPreviewState) => {
      const content = serializeStudyPlanContent(state);
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? { ...item, content, citations: [] } : item
        )
      );
      try {
        await updateTutorMessage(message.id, content);
      } catch (error) {
        onToast(`Unable to save study plan preview: ${errorMessage(error)}`);
      }
    },
    [onToast]
  );

  const addSelectedStudyPlanEvents = useCallback(
    async (message: TutorMessage, state: StudyPlanPreviewState) => {
      if (state.addedCount !== null || !state.selectedIndexes.length) return;
      const events = state.selectedIndexes.map((index) => state.events[index]);
      try {
        const validated = parseStudyPlanResponse(
          JSON.stringify({ summary: state.summary, events }),
          { workspaceIds: studyPlanWorkspaceIds }
        );
        setAddingStudyPlanMessageId(message.id);
        await bulkCreateCalendarEvents(validated.events);
        const updatedState = {
          ...state,
          addedCount: validated.events.length,
        };
        const content = serializeStudyPlanContent(updatedState);
        try {
          await updateTutorMessage(message.id, content);
        } catch (error) {
          onToast(
            `Events were added, but the preview could not be saved: ${errorMessage(error)}`
          );
        }
        setMessages((current) =>
          current.map((item) =>
            item.id === message.id ? { ...item, content, citations: [] } : item
          )
        );
      } catch (error) {
        onToast(`Unable to add study plan events: ${errorMessage(error)}`);
      } finally {
        setAddingStudyPlanMessageId(null);
      }
    },
    [onToast, studyPlanWorkspaceIds]
  );

  const toggleDictation = useCallback(() => {
    if (isListening) {
      stopDictationRef.current?.();
      stopDictationRef.current = null;
      setIsListening(false);
      return;
    }
    setIsListening(true);
    stopDictationRef.current = startDictation({
      onFinalTranscript: (transcript) => {
        if (!transcript) return;
        setDraft((current) =>
          current.trim() ? `${current.trimEnd()} ${transcript}` : transcript
        );
      },
      onEnd: () => {
        stopDictationRef.current = null;
        setIsListening(false);
      },
      onError: (msg) => {
        stopDictationRef.current = null;
        setIsListening(false);
        onToast(msg);
      },
    });
  }, [isListening, onToast]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (isHistoryOpen) {
        setIsHistoryOpen(false);
      } else if (isActionsMenuOpen) {
        setIsActionsMenuOpen(false);
      } else {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [isActionsMenuOpen, isHistoryOpen, isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || (!isActionsMenuOpen && !isHistoryOpen)) {
      return;
    }
    const handleOutsidePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !popoverContainerRef.current?.contains(event.target)
      ) {
        setIsActionsMenuOpen(false);
        setIsHistoryOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointerDown);
    return () =>
      document.removeEventListener("pointerdown", handleOutsidePointerDown);
  }, [isActionsMenuOpen, isHistoryOpen, isOpen]);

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
      controllerRef.current?.abort();
      setIsVisible(false);
      if (shouldReduceMotion()) {
        setIsRendered(false);
      } else {
        exitTimerRef.current = window.setTimeout(
          () => setIsRendered(false),
          getMotionDuration(320)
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
    if (!isOpen) return;
    let active = true;

    listTutorThreads(workspaceId)
      .then((loadedThreads) => {
        if (!active) return;
        setThreads(loadedThreads);
        const currentId = activeThreadIdRef.current;
        const preserveLesson = preserveAutoAttachRef.current;
        if (!currentId && skipAutoSelectThreadRef.current) {
          preserveAutoAttachRef.current = null;
          return;
        }
        const currentThread = loadedThreads.find(
          (thread) => thread.id === currentId
        );
        const nextThread = currentThread ?? loadedThreads[0] ?? null;
        if (nextThread?.id !== currentId) {
          setCurrentThread(nextThread?.id ?? null);
          setAttachedLesson(preserveLesson ?? nextThread?.lessonContext ?? null);
        } else if (nextThread && !currentId) {
          setAttachedLesson(preserveLesson ?? nextThread.lessonContext);
        } else if (preserveLesson) {
          setAttachedLesson(preserveLesson);
        }
        if (preserveLesson) {
          preserveAutoAttachRef.current = null;
        }
      })
      .catch((error: unknown) => onToast(`Unable to load tutor history: ${errorMessage(error)}`));

    return () => {
      active = false;
    };
  }, [isOpen, workspaceId, onToast]);

  useEffect(() => {
    const threadId = activeThreadId;
    const generation = ++threadLoadGenerationRef.current;

    if (!threadId) {
      setMessages([]);
      setNextCursor(null);
      setHasMoreMessages(false);
      setIsLoadingThread(false);
      pendingScrollAnchorRef.current = null;
      isPrependingMessagesRef.current = false;
      return;
    }

    if (skipLoadThreadRef.current === threadId) {
      skipLoadThreadRef.current = null;
      setMessages([]);
      setNextCursor(null);
      setHasMoreMessages(false);
      setIsLoadingThread(false);
      pendingScrollAnchorRef.current = null;
      isPrependingMessagesRef.current = false;
      return;
    }

    setMessages([]);
    setIsLoadingThread(true);
    setHasMoreMessages(false);
    setNextCursor(null);
    void loadTutorMessagePage(threadId)
      .then((page) => {
        if (
          generation !== threadLoadGenerationRef.current ||
          activeThreadIdRef.current !== threadId
        ) {
          return;
        }
        forceScrollToBottomRef.current = true;
        setMessages(page.messages);
        setHasMoreMessages(page.hasMore);
        setNextCursor(page.nextCursor);
      })
      .catch((error: unknown) => {
        if (generation === threadLoadGenerationRef.current) {
          onToast(`Unable to load tutor messages: ${errorMessage(error)}`);
        }
      })
      .finally(() => {
        if (generation === threadLoadGenerationRef.current) {
          setIsLoadingThread(false);
        }
      });

    return () => {
      threadLoadGenerationRef.current += 1;
    };
  }, [activeThreadId, onToast]);

  useLayoutEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;

    const anchor = pendingScrollAnchorRef.current;
    if (anchor && isPrependingMessagesRef.current) {
      container.scrollTop =
        anchor.top + (container.scrollHeight - anchor.height);
      pendingScrollAnchorRef.current = null;
      isPrependingMessagesRef.current = false;
      return;
    }

    if (forceScrollToBottomRef.current || shouldStickToBottomRef.current) {
      container.scrollTop = container.scrollHeight;
      forceScrollToBottomRef.current = false;
    }
  }, [messages]);

  const refreshThreads = useCallback(async () => {
    const loadedThreads = await listTutorThreads(workspaceId);
    setThreads(loadedThreads);
    onThreadsUpdated?.();
  }, [workspaceId, onThreadsUpdated]);

  const loadOlderMessages = useCallback(async () => {
    const threadId = activeThreadIdRef.current;
    const container = messagesContainerRef.current;
    if (
      !threadId ||
      !hasMoreMessages ||
      !nextCursor ||
      isLoadingOlderRef.current ||
      !container
    ) {
      return;
    }

    isLoadingOlderRef.current = true;
    setIsLoadingOlder(true);
    pendingScrollAnchorRef.current = {
      height: container.scrollHeight,
      top: container.scrollTop,
    };

    try {
      const page = await loadTutorMessagePage(threadId, nextCursor);
      if (activeThreadIdRef.current !== threadId) {
        pendingScrollAnchorRef.current = null;
        return;
      }
      isPrependingMessagesRef.current = true;
      setMessages((currentMessages) => [
        ...page.messages,
        ...currentMessages,
      ]);
      setHasMoreMessages(page.hasMore);
      setNextCursor(page.nextCursor);
    } catch (error) {
      pendingScrollAnchorRef.current = null;
      isPrependingMessagesRef.current = false;
      onToast(`Unable to load older tutor messages: ${errorMessage(error)}`);
    } finally {
      isLoadingOlderRef.current = false;
      setIsLoadingOlder(false);
    }
  }, [hasMoreMessages, nextCursor, onToast]);

  useEffect(() => {
    const root = messagesContainerRef.current;
    const sentinel = topSentinelRef.current;
    if (!root || !sentinel || !activeThreadId || !hasMoreMessages) return;

    if (typeof window.IntersectionObserver === "function") {
      const observer = new window.IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting) void loadOlderMessages();
        },
        { root, rootMargin: "72px 0px 0px" }
      );
      observer.observe(sentinel);
      return () => observer.disconnect();
    }

    const loadWhenNearTop = () => {
      if (root.scrollTop <= 72) void loadOlderMessages();
    };
    root.addEventListener("scroll", loadWhenNearTop, { passive: true });
    return () => root.removeEventListener("scroll", loadWhenNearTop);
  }, [activeThreadId, hasMoreMessages, loadOlderMessages]);

  const stopGeneration = () => controllerRef.current?.abort();

  const handleSend = async (
    event?: FormEvent<HTMLFormElement> | null,
    promptOverride?: string
  ) => {
    event?.preventDefault();
    const prompt = (promptOverride ?? draft).trim();
    if (!prompt) return;

    const workspaceMatch = prompt.match(
      /^\/(?:study-space|workspace)(?:\s+([\s\S]*))?$/i
    );
    if (workspaceMatch && onSlashAction) {
      setDraft("");
      onSlashAction("new_workspace", workspaceMatch[1]?.trim() || undefined);
      return;
    }
    if (/^\/curriculum$/i.test(prompt) && onSlashAction) {
      setDraft("");
      onSlashAction("new_curriculum");
      return;
    }
    if (/^\/quiz$/i.test(prompt) && onSlashAction) {
      setDraft("");
      onSlashAction("start_quiz");
      return;
    }
    if (/^\/flashcards$/i.test(prompt) && onSlashAction && flashcardsEnabled) {
      setDraft("");
      onSlashAction("open_flashcards");
      return;
    }
    if (/^\/vault$/i.test(prompt) && onSlashAction) {
      setDraft("");
      onSlashAction("open_vault");
      return;
    }
    if (/^\/clear$/i.test(prompt)) {
      setDraft("");
      if (activeThreadIdRef.current) {
        void requestChatHistoryClear();
      } else {
        createNewChat();
      }
      return;
    }

    const studyPlanMatch = studyCalendarEnabled
      ? prompt.match(/^\/plan(?:\s+([\s\S]*))?$/i)
      : null;
    const studyPlanRequest = studyPlanMatch?.[1]?.trim() ?? "";
    if (
      !prompt ||
      isLoadingThread ||
      (controllerRef.current && !controllerRef.current.signal.aborted)
    ) {
      return;
    }

    const conversationHistory = messages
      .filter((message) => message.content)
      .slice(-6)
      .map((message) => ({
        role: message.role,
        content: visibleTutorContent(message.content),
        attached_lesson_title: message.attached_lesson_title,
      }));
    let threadId = activeThreadIdRef.current;
    let assistantMessageId = "";
    let userMessage: TutorMessage;
    let assistantMessage: TutorMessage;

    try {
      const currentThread = threads.find((thread) => thread.id === threadId);
      const isFirstPrompt = !currentThread || currentThread.title === "New chat";
      const title = isFirstPrompt ? createTutorThreadTitle(prompt) : undefined;

      if (!threadId) {
        const thread = await createTutorThread(
          workspaceId,
          title ?? createTutorThreadTitle(prompt),
          attachedLesson?.id ?? null
        );
        const createdThread = {
          ...thread,
          lessonContext: attachedLesson,
        };
        threadId = thread.id;
        skipLoadThreadRef.current = thread.id;
        skipAutoSelectThreadRef.current = false;
        setCurrentThread(thread.id);
        setThreads((current) => [createdThread, ...current]);
      } else {
        await updateTutorThread(threadId, {
          workspaceId,
          nodeId: attachedLesson?.id ?? null,
          title,
        });
        setThreads((current) =>
          current.map((thread) =>
            thread.id === threadId
              ? {
                  ...thread,
                  title: title ?? thread.title,
                  workspace_id: workspaceId,
                  node_id: attachedLesson?.id ?? null,
                  lessonContext: attachedLesson,
                  updated_at: Date.now(),
                }
              : thread
          )
        );
      }

      userMessage = {
        id: crypto.randomUUID(),
        thread_id: threadId,
        role: "user",
        content: prompt,
        attached_lesson_title: attachedLesson?.title ?? null,
        citations: [],
        created_at: Date.now(),
      };
      assistantMessageId = crypto.randomUUID();
      assistantMessage = {
        id: assistantMessageId,
        thread_id: threadId,
        role: "assistant",
        content: "",
        attached_lesson_title: attachedLesson?.title ?? null,
        citations: [],
        created_at: Date.now(),
      };
      await insertTutorMessage(userMessage);
      await insertTutorMessage(assistantMessage);
    } catch (error) {
      setDraft(prompt);
      onToast(`Unable to save tutor message: ${errorMessage(error)}`);
      return;
    }

    setDraft("");
    shouldStickToBottomRef.current = true;
    setMessages((current) =>
      activeThreadIdRef.current === threadId
        ? [...current, userMessage, assistantMessage]
        : current
    );
    onThreadsUpdated?.();

    const controller = new AbortController();
    controllerRef.current?.abort();
    controllerRef.current = controller;
    setSendingThreadId(threadId);
    const streamedChunks: string[] = [];
    let updateFrame: number | null = null;
    const cancelPendingUpdate = () => {
      if (updateFrame !== null) {
        cancelAnimationFrame(updateFrame);
        updateFrame = null;
      }
    };

    try {
      let reply: string;
      let citations: string[];
      if (studyPlanMatch && !studyPlanRequest) {
        reply = "What would you like the study calendar plan to cover?";
        citations = [];
      } else if (studyPlanMatch) {
        const parsedPlan = await generateCalendarStudyPlan({
          request: studyPlanRequest,
          today: localIsoDate(),
          workspaces: calendarWorkspaces,
          signal: controller.signal,
        });
        reply = serializeStudyPlanContent({
          summary: parsedPlan.summary,
          baseEvents: parsedPlan.events,
          events: parsedPlan.events,
          selectedIndexes: parsedPlan.events.map((_, index) => index),
          edits: [],
          addedCount: null,
        });
        citations = [];
      } else {
        setTutorStreamStage("gathering_context");
        const response = await askGroundedTutor(
          prompt,
          activeNodeTitle,
          workspaceId ?? undefined,
          {
            signal: controller.signal,
            lessonContext: attachedLesson,
            dashboardContext: attachedLesson ? null : dashboardContext,
            userProfile,
            interactionStyle: chatSettings.interactionStyle,
            rollingSummary: threads.find((thread) => thread.id === threadId)
              ?.rolling_summary,
            history: conversationHistory,
            askFollowUpQuestions: chatSettings.askFollowUpQuestions,
            preferConciseReplies: chatSettings.preferConciseReplies,
            onPayload: setPayloadMetrics,
            onStage: (stage) => {
              if (activeThreadIdRef.current === threadId) {
                setTutorStreamStage(stage);
              }
            },
            onChunk: studyPlanMatch
              ? undefined
              : (chunk) => {
                  setTutorStreamStage(null);
                  streamedChunks.push(chunk);
                  if (updateFrame === null) {
                    updateFrame = requestAnimationFrame(() => {
                      updateFrame = null;
                      const content = streamedChunks.join("");
                      if (activeThreadIdRef.current === threadId) {
                        setMessages((current) =>
                          current.map((message) =>
                            message.id === assistantMessageId
                              ? { ...message, content }
                              : message
                          )
                        );
                      }
                    });
                  }
                },
          }
        );
        reply = response.reply;
        citations = response.citations;
      }
      cancelPendingUpdate();
      await updateTutorMessage(assistantMessageId, reply, citations);
      if (activeThreadIdRef.current === threadId) {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessageId
              ? { ...message, content: reply, citations }
              : message
          )
        );
      }
      await refreshThreads().catch((refreshError: unknown) =>
        onToast(`Unable to refresh tutor history: ${errorMessage(refreshError)}`)
      );
      const threadForSummary = threads.find(
        (thread) => thread.id === threadId
      );
      if (threadForSummary) {
        void summarizeTutorThread(threadForSummary)
          .then(refreshThreads)
          .catch((summaryError: unknown) =>
            onToast(
              `Unable to update tutor memory: ${errorMessage(summaryError)}`
            )
          );
      }
    } catch (error) {
      cancelPendingUpdate();
      const stopped = controller.signal.aborted;
      const partialReply = streamedChunks.join("");
      const content = stopped
        ? partialReply
          ? `${partialReply}\n\n_Stopped._`
          : "_Stopped._"
        : partialReply
          ? `${partialReply}\n\n_Stream interrupted: ${errorMessage(error)}_`
          : `Error: ${errorMessage(error)}`;
      await updateTutorMessage(assistantMessageId, content).catch(
        (saveError: unknown) =>
          onToast(`Unable to save tutor response: ${errorMessage(saveError)}`)
      );
      if (activeThreadIdRef.current === threadId) {
        setMessages((current) =>
          current.map((message) =>
            message.id === assistantMessageId
              ? { ...message, content, citations: [] }
              : message
          )
        );
      }
      if (!stopped) onToast(content);
      await refreshThreads().catch((refreshError: unknown) =>
        onToast(`Unable to refresh tutor history: ${errorMessage(refreshError)}`)
      );
    } finally {
      cancelPendingUpdate();
      setTutorStreamStage(null);
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setSendingThreadId(null);
      }
    }
  };

  const createNewChat = () => {
    stopGeneration();
    skipAutoSelectThreadRef.current = true;
    preserveAutoAttachRef.current = null;
    setCurrentThread(null);
    setAttachedLesson(null);
    setPayloadMetrics(null);
    setMessages([]);
    setHasMoreMessages(false);
    setNextCursor(null);
    setIsHistoryOpen(false);
  };

  const createNewChatRef = useRef(createNewChat);
  createNewChatRef.current = createNewChat;
  const activeLessonRef = useRef(activeLesson);
  activeLessonRef.current = activeLesson;
  const updateAttachedLessonRef = useRef<
    (lessonContext: TutorLessonContext | null) => Promise<void>
  >(async () => {});

  useEffect(() => {
    if (!commandRequest) return;
    if (typeof commandRequest.expanded === "boolean") {
      setIsExpanded(commandRequest.expanded);
    }
    if (commandRequest.action === "new_chat") {
      createNewChatRef.current();
    } else if (commandRequest.action === "open_thread" && commandRequest.threadId) {
      stopGeneration();
      skipAutoSelectThreadRef.current = false;
      preserveAutoAttachRef.current = null;
      setCurrentThread(commandRequest.threadId);
      setPayloadMetrics(null);
      setIsHistoryOpen(false);
      setRenamingThreadId(null);
    } else if (commandRequest.action === "ask_prompt") {
      setIsHistoryOpen(false);
      setIsActionsMenuOpen(false);
      const currentActiveLesson = activeLessonRef.current;
      if (
        currentActiveLesson &&
        commandRequest.lessonNodeId !== null &&
        (!commandRequest.lessonNodeId ||
          currentActiveLesson.id === commandRequest.lessonNodeId)
      ) {
        const lessonContext = toLessonContext(currentActiveLesson);
        detachedLessonIdsRef.current.delete(currentActiveLesson.id);
        preserveAutoAttachRef.current = lessonContext;
        void updateAttachedLessonRef.current(lessonContext);
      }
      if (typeof commandRequest.prompt === "string") {
        setDraft(commandRequest.prompt);
      }
      window.requestAnimationFrame(() => {
        const composer = composerRef.current;
        if (!composer) return;
        composer.focus();
        const end = composer.value.length;
        composer.setSelectionRange(end, end);
      });
    }
    onCommandHandled?.(commandRequest.requestId);
  }, [commandRequest, onCommandHandled]);

  const selectThread = (thread: TutorThread) => {
    skipAutoSelectThreadRef.current = false;
    if (thread.id === activeThreadIdRef.current) {
      setIsHistoryOpen(false);
      return;
    }
    stopGeneration();
    setCurrentThread(thread.id);
    setAttachedLesson(thread.lessonContext);
    setPayloadMetrics(null);
    setIsHistoryOpen(false);
    setRenamingThreadId(null);
  };

  const handleDeleteThread = async (thread: TutorThread) => {
    const isActive = thread.id === activeThreadIdRef.current;
    if (isActive) stopGeneration();
    await deleteTutorThread(thread.id);
    const remainingThreads = threads.filter(
      (candidate) => candidate.id !== thread.id
    );
    setThreads(remainingThreads);
    onThreadsUpdated?.();
    if (isActive) {
      const nextThread = remainingThreads[0] ?? null;
      setCurrentThread(nextThread?.id ?? null);
      setAttachedLesson(nextThread?.lessonContext ?? null);
    }
  };

  const requestThreadDeletion = async (thread: TutorThread) => {
    if (preparingDeleteThreadId) return;
    setPreparingDeleteThreadId(thread.id);
    try {
      const messageCount = await countTutorThreadMessages(thread.id);
      setDeleteConfirmation({ kind: "thread", thread, messageCount });
    } catch (error) {
      onToast(`Unable to inspect tutor chat: ${errorMessage(error)}`);
    } finally {
      setPreparingDeleteThreadId(null);
    }
  };

  const requestChatHistoryClear = async () => {
    const threadId = activeThreadIdRef.current;
    if (!threadId || preparingDeleteThreadId) return;
    setPreparingDeleteThreadId(threadId);
    try {
      const messageCount = await countTutorThreadMessages(threadId);
      const thread = threads.find((item) => item.id === threadId);
      setDeleteConfirmation({
        kind: "history",
        threadId,
        threadTitle: thread?.title ?? "Current tutor chat",
        messageCount,
      });
    } catch (error) {
      onToast(`Unable to inspect tutor chat: ${errorMessage(error)}`);
    } finally {
      setPreparingDeleteThreadId(null);
    }
  };

  const handleRenameThread = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renamingThreadId || !renameValue.trim()) return;
    try {
      await renameTutorThread(renamingThreadId, renameValue);
      setThreads((current) =>
        current.map((thread) =>
          thread.id === renamingThreadId
            ? {
                ...thread,
                title: renameValue.trim(),
                updated_at: Date.now(),
              }
            : thread
        )
      );
      onThreadsUpdated?.();
      setRenamingThreadId(null);
      setRenameValue("");
    } catch (error) {
      onToast(`Unable to rename tutor chat: ${errorMessage(error)}`);
    }
  };

  const updateAttachedLesson = async (
    lessonContext: TutorLessonContext | null
  ) => {
    const threadId = activeThreadIdRef.current;
    if (threadId) {
      try {
        await updateTutorThread(threadId, {
          workspaceId,
          nodeId: lessonContext?.id ?? null,
        });
        setThreads((current) =>
          current.map((thread) =>
            thread.id === threadId
              ? {
                  ...thread,
                  node_id: lessonContext?.id ?? null,
                  lessonContext,
                  updated_at: Date.now(),
                }
              : thread
          )
        );
        onThreadsUpdated?.();
      } catch (error) {
        onToast(`Unable to update lesson context: ${errorMessage(error)}`);
        return;
      }
    }
    setAttachedLesson(lessonContext);
  };
  updateAttachedLessonRef.current = updateAttachedLesson;

  const handleClearChat = async (threadId: string) => {
    if (threadId === activeThreadIdRef.current) stopGeneration();
    await clearTutorThreadMessages(threadId);
    if (activeThreadIdRef.current === threadId) {
      setMessages([]);
      setHasMoreMessages(false);
      setNextCursor(null);
      shouldStickToBottomRef.current = true;
    }
    setThreads((current) =>
      current.map((thread) =>
        thread.id === threadId
          ? {
              ...thread,
              rolling_summary: "",
              summary_cursor_created_at: null,
              summary_cursor_id: null,
              updated_at: Date.now(),
            }
          : thread
      )
    );
    onThreadsUpdated?.();
  };

  const handleScroll = () => {
    const container = messagesContainerRef.current;
    if (!container) return;
    const distanceFromBottom =
      container.scrollHeight - container.clientHeight - container.scrollTop;
    shouldStickToBottomRef.current = distanceFromBottom < 80;
  };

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

  if (!isRendered) return null;

  const groupedThreads = groupThreads(threads);
  const activeThread = threads.find(
    (thread) => thread.id === activeThreadId
  );
  const availableLesson = activeLesson
    ? toLessonContext(activeLesson)
    : null;

  return (
    <aside
      onTransitionEnd={handleTransitionEnd}
      aria-hidden={!isOpen}
      inert={!isOpen}
      className={`tutor-drawer-panel absolute inset-y-0 right-0 flex h-full max-w-full flex-col overflow-hidden border-l border-hairline bg-canvas ${
        isExpanded ? "tutor-drawer-panel-expanded" : ""
      } ${
        isVisible ? "tutor-drawer-panel-visible" : ""
      }`}
    >
      {/* Header */}
      <div
        ref={popoverContainerRef}
        className="relative flex min-h-14 min-w-0 items-center gap-2 border-b border-hairline bg-canvas px-3.5 py-2"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2 w-2 shrink-0 rounded-full bg-accent"
          />
          <h3
            className="truncate whitespace-nowrap font-serif text-[16px] font-medium tracking-[-0.015em] text-ink-1"
            title={
              activeThread?.title ??
              (chatSettings.interactionStyle === "tutor"
                ? "Socratic tutor"
                : "AI assistant")
            }
          >
            {chatSettings.interactionStyle === "tutor"
              ? "Socratic tutor"
              : "AI assistant"}
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setIsActionsMenuOpen(false);
              setIsHistoryOpen((open) => !open);
            }}
            className={`inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-control text-[12px] font-medium transition shell:min-h-8 ${
              isExpanded ? "px-2.5 shell:min-w-0" : "shell:h-8 shell:w-8 shell:min-w-8"
            } ${
              isHistoryOpen
                ? "bg-well text-ink-1"
                : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            }`}
            aria-label="Chat history"
            aria-expanded={isHistoryOpen}
            title="Chat history"
          >
            <History className="h-4 w-4 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            {isExpanded && <span className="hidden shell:inline">History</span>}
          </button>
          <button
            type="button"
            onClick={() => void createNewChat()}
            className="grid min-h-11 min-w-11 place-items-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 shell:h-8 shell:w-8 shell:min-h-8 shell:min-w-8"
            aria-label="New chat"
            title="New chat"
          >
            <Plus className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((e) => !e)}
            data-panel-expand="true"
            className="panel-expand-toggle hidden min-h-11 min-w-11 place-items-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 shell:grid shell:h-8 shell:w-8 shell:min-h-8 shell:min-w-8"
            aria-label={isExpanded ? "Collapse tutor panel" : "Expand tutor panel"}
            aria-pressed={isExpanded}
            title={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? (
              <Minimize2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            ) : (
              <Maximize2 className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setIsHistoryOpen(false);
              setIsActionsMenuOpen((open) => !open);
            }}
            className={`grid min-h-11 min-w-11 place-items-center rounded-control transition shell:h-8 shell:w-8 shell:min-h-8 shell:min-w-8 ${
              isActionsMenuOpen
                ? "bg-well text-ink-1"
                : "text-ink-2 hover:bg-[var(--color-hover)] hover:text-ink-1"
            }`}
            aria-label="More tutor actions"
            aria-expanded={isActionsMenuOpen}
            title="More tutor actions"
          >
            <MoreHorizontal className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="group/close grid min-h-11 min-w-11 place-items-center rounded-control text-ink-2 transition hover:bg-[var(--color-hover)] hover:text-ink-1 focus-visible:outline-2 focus-visible:outline-[var(--color-focus-ring)] shell:h-8 shell:w-8 shell:min-h-8 shell:min-w-8"
            aria-label="Close tutor panel"
            title="Close tutor panel"
          >
            <ArrowLeft className="h-4 w-4 shell:hidden" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
            <PanelRightClose className="hidden h-4 w-4 motion-safe:transition-transform motion-safe:duration-150 group-hover/close:translate-x-px motion-reduce:transform-none motion-reduce:transition-none shell:block" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
          </button>
        </div>

        <AnimatedPresence
          present={isActionsMenuOpen}
          motion="popover"
          className="absolute right-3 top-full z-40 mt-1.5 w-64"
          exitDuration={170}
        >
          <div
            aria-label="Tutor actions"
            className="motion-popover space-y-3 rounded-card border border-hairline bg-overlay p-3 shadow-overlay"
          >
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
              <p className="text-[12px] font-medium text-ink-3">
                Chat settings
              </p>
            </div>
            <div className="grid grid-cols-2 gap-0.5 rounded-control border border-hairline bg-well p-0.5">
              <button
                type="button"
                aria-pressed={chatSettings.interactionStyle === "tutor"}
                onClick={() =>
                  updateChatSettings({
                    ...chatSettings,
                    interactionStyle: "tutor",
                  })
                }
                className={`rounded-xs px-2 py-1.5 text-[12px] font-medium transition ${
                  chatSettings.interactionStyle === "tutor"
                    ? "border border-hairline bg-raised text-ink-1"
                    : "border border-transparent text-ink-2 hover:text-ink-1"
                }`}
              >
                Socratic tutor
              </button>
              <button
                type="button"
                aria-pressed={chatSettings.interactionStyle === "assistant"}
                onClick={() =>
                  updateChatSettings({
                    ...chatSettings,
                    interactionStyle: "assistant",
                  })
                }
                className={`rounded-xs px-2 py-1.5 text-[12px] font-medium transition ${
                  chatSettings.interactionStyle === "assistant"
                    ? "border border-hairline bg-raised text-ink-1"
                    : "border border-transparent text-ink-2 hover:text-ink-1"
                }`}
              >
                AI assistant
              </button>
            </div>
            <p className="text-[12px] leading-4 text-ink-3">
              {chatSettings.interactionStyle === "tutor"
                ? "Guides you with questions and explanations."
                : "Answers directly without forcing a tutoring style."}
            </p>
            <div className="divide-y divide-hairline border-t border-hairline">
              <div className="flex items-center justify-between gap-3 py-2.5 text-[12px] text-ink-1">
                <span>Ask follow-up questions</span>
                <ToggleSwitch
                  checked={chatSettings.askFollowUpQuestions}
                  onChange={(next) =>
                    updateChatSettings({
                      ...chatSettings,
                      askFollowUpQuestions: next,
                    })
                  }
                  aria-label="Ask follow-up questions"
                />
              </div>
              <div className="flex items-center justify-between gap-3 py-2.5 text-[12px] text-ink-1">
                <span>Prefer concise replies</span>
                <ToggleSwitch
                  checked={chatSettings.preferConciseReplies}
                  onChange={(next) =>
                    updateChatSettings({
                      ...chatSettings,
                      preferConciseReplies: next,
                    })
                  }
                  aria-label="Prefer concise replies"
                />
              </div>
            </div>
            <div className="border-t border-hairline pt-2">
              <button
                type="button"
                onClick={() => {
                  setIsActionsMenuOpen(false);
                  void requestChatHistoryClear();
                }}
                disabled={
                  !activeThreadId || preparingDeleteThreadId === activeThreadId
                }
                className="flex w-full items-center gap-2 rounded-control px-2 py-2 text-left text-[12px] font-medium text-danger transition hover:bg-[var(--color-danger-soft)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                Clear current chat
              </button>
            </div>
          </div>
        </AnimatedPresence>

        <AnimatedPresence
          present={isHistoryOpen}
          motion="popover"
          className="absolute right-3 top-full z-30 mt-1.5 w-[min(340px,calc(100vw-32px))]"
          exitDuration={170}
        >
          <div className="motion-popover origin-top-right max-h-[min(60dvh,480px)] overflow-y-auto rounded-card border border-hairline bg-overlay p-2 shadow-overlay">
            <p className="px-2 pb-1.5 pt-0.5 text-[12px] font-medium text-ink-3">
              Chat history
            </p>
            {groupedThreads.length === 0 ? (
              <p className="px-3 py-5 text-center text-[13px] text-ink-3">
                No tutor chats yet.
              </p>
            ) : (
              groupedThreads.map((group) => (
                <section key={group.title} className="mb-2 last:mb-0">
                  <h4 className="px-2 py-1 text-[12px] font-medium text-ink-3">
                    {group.title}
                  </h4>
                  {group.threads.map((thread) => (
                    <div
                      key={thread.id}
                      className={`group flex items-center gap-1 rounded-control px-2 py-1.5 ${
                        thread.id === activeThreadId
                          ? "bg-accent-soft text-accent"
                          : "hover:bg-[var(--color-hover)]"
                      }`}
                    >
                      {renamingThreadId === thread.id ? (
                        <form
                          onSubmit={(event) => void handleRenameThread(event)}
                          className="flex min-w-0 flex-1 items-center gap-1"
                        >
                          <input
                            autoFocus
                            value={renameValue}
                            onChange={(event) =>
                              setRenameValue(event.target.value)
                            }
                            onKeyDown={(event) => {
                              if (event.key === "Escape") {
                                setRenamingThreadId(null);
                                setRenameValue("");
                              }
                            }}
                            className="min-h-11 min-w-0 flex-1 rounded-xs border border-hairline bg-raised px-2 py-1 text-[16px] text-ink-1 outline-none focus:border-strong-line shell:min-h-0 shell:text-[12px]"
                            aria-label="Chat title"
                          />
                          <button
                            type="submit"
                            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xs text-accent hover:bg-raised shell:min-h-0 shell:min-w-0 shell:p-1"
                            aria-label="Save chat title"
                          >
                            <Check className="h-3.5 w-3.5" strokeWidth={ICON_STROKE_WIDTH} />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => selectThread(thread)}
                            className="min-w-0 flex-1 truncate text-left text-[13px] text-ink-1 hover:bg-transparent"
                          >
                            {thread.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingThreadId(thread.id);
                              setRenameValue(thread.title);
                            }}
                            className="mobile-action-control grid place-items-center rounded-xs p-1 text-ink-3 opacity-0 transition hover:bg-raised hover:text-ink-1 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none),(pointer:coarse)]:opacity-100"
                            title="Rename chat"
                            aria-label={`Rename ${thread.title}`}
                          >
                            <Pencil className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void requestThreadDeletion(thread)}
                            disabled={preparingDeleteThreadId === thread.id}
                            className="mobile-action-control grid place-items-center rounded-xs p-1 text-ink-3 opacity-0 transition hover:bg-[var(--color-danger-soft)] hover:text-danger group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 disabled:opacity-40 [@media(hover:none),(pointer:coarse)]:opacity-100"
                            title="Delete chat"
                            aria-label={`Delete ${thread.title}`}
                          >
                            {preparingDeleteThreadId === thread.id ? (
                              <LoaderCircle className="h-3 w-3 animate-spin" />
                            ) : (
                              <Trash2 className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} />
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </section>
              ))
            )}
          </div>
        </AnimatedPresence>
      </div>

      <div
        ref={messagesContainerRef}
        onScroll={handleScroll}
        className={`mobile-native-scroll min-h-0 flex-1 overflow-y-auto bg-canvas select-text ${
          isExpanded ? "px-4 py-4 shell:px-6 shell:py-7" : "px-4 py-4"
        }`}
      >
        <div className={isExpanded ? "mx-auto max-w-2xl" : undefined}>
        <div ref={topSentinelRef} className="h-px" />
        {isLoadingOlder && (
          <div
            aria-live="polite"
            className="sticky top-1 z-10 mx-auto -mb-6 flex h-6 w-fit items-center rounded-control border border-hairline bg-overlay px-2.5 text-[12px] text-ink-3 shadow-overlay"
          >
            Loading earlier messages…
          </div>
        )}
        {isLoadingThread ? (
          <div className="flex h-full items-center justify-center">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-accent border-t-transparent" />
          </div>
        ) : messages.length === 0 ? (
          <div
            className={
              isExpanded
                ? "mx-auto my-10 max-w-lg text-center"
                : "py-5"
            }
          >
            <h4
              className={
                isExpanded
                  ? "font-serif text-[26px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1"
                  : "font-serif text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-ink-1"
              }
            >
              {chatSettings.interactionStyle === "tutor"
                ? "What would you like to learn?"
                : "What can I help you with?"}
            </h4>
            <p className="mt-1.5 text-[13px] leading-5 text-ink-2">
              {chatSettings.interactionStyle === "tutor"
                ? "Guided questions to help you reason through ideas."
                : "Clear, direct explanations grounded in your notes."}
            </p>

            {/* Quick 1-tap mode switcher */}
            <div
              role="group"
              aria-label="Tutor response style"
              className={`mt-4 inline-flex items-center gap-0.5 rounded-control border border-hairline bg-well p-0.5 ${
                isExpanded ? "mx-auto" : ""
              }`}
            >
              <button
                type="button"
                aria-pressed={chatSettings.interactionStyle === "tutor"}
                onClick={() =>
                  updateChatSettings({
                    ...chatSettings,
                    interactionStyle: "tutor",
                  })
                }
                className={`min-h-11 rounded-xs px-4 py-1 text-[12px] font-medium transition shell:min-h-0 shell:px-3 ${
                  chatSettings.interactionStyle === "tutor"
                    ? "bg-raised text-ink-1 shadow-card"
                    : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                }`}
              >
                Socratic
              </button>
              <button
                type="button"
                aria-pressed={chatSettings.interactionStyle === "assistant"}
                onClick={() =>
                  updateChatSettings({
                    ...chatSettings,
                    interactionStyle: "assistant",
                  })
                }
                className={`min-h-11 rounded-xs px-4 py-1 text-[12px] font-medium transition shell:min-h-0 shell:px-3 ${
                  chatSettings.interactionStyle === "assistant"
                    ? "bg-raised text-ink-1 shadow-card"
                    : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
                }`}
              >
                Direct
              </button>
            </div>

            {attachedLesson ? (
              <div className="mt-5 rounded-card border border-hairline bg-raised p-4 text-left shadow-card">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent">
                    <BookOpen
                      className="h-4 w-4"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                      Lesson context
                    </p>
                    <p className="truncate text-[13px] font-medium text-ink-1">
                      {attachedLesson.title}
                    </p>
                  </div>
                </div>
                <div className="mt-3 grid gap-1.5">
                  {[
                    {
                      label: "Explain with an analogy",
                      icon: Lightbulb,
                      prompt: `Explain ${attachedLesson.title} with a clear everyday analogy.`,
                    },
                    {
                      label: "Quiz me on 1 tricky point",
                      icon: HelpCircle,
                      prompt: `Quiz me on 1 tricky point from ${attachedLesson.title}.`,
                    },
                    {
                      label: "Walk through a worked example",
                      icon: GraduationCap,
                      prompt: `Walk through a worked example for ${attachedLesson.title}, step by step.`,
                    },
                  ].map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        disabled={isLoadingThread}
                        onClick={() => void handleSend(null, item.prompt)}
                        className="group/quick flex min-h-11 w-full items-center gap-2.5 rounded-control border border-hairline bg-canvas px-3 py-2 text-left text-[13px] font-medium text-ink-1 transition hover:border-strong-line hover:bg-well focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <ItemIcon
                          className="h-3.5 w-3.5 shrink-0 text-ink-3 transition group-hover/quick:text-accent"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1">{item.label}</span>
                        <Send
                          className="h-3.5 w-3.5 shrink-0 text-ink-4 transition group-hover/quick:text-accent"
                          strokeWidth={ICON_STROKE_WIDTH}
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : availableLesson ? (
              <button
                type="button"
                onClick={() => {
                  detachedLessonIdsRef.current.delete(availableLesson.id);
                  void updateAttachedLesson(availableLesson);
                }}
                className="group mt-5 flex w-full items-center gap-3 rounded-card border border-hairline bg-raised p-3.5 text-left shadow-card transition hover:border-strong-line hover:shadow-card-hover"
              >
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-accent-soft text-accent">
                  <BookOpen
                    className="h-4 w-4"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                    Active lesson
                  </span>
                  <span className="block truncate text-[13px] font-medium text-ink-1">
                    Attach {availableLesson.title}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-ink-4 transition group-hover:translate-x-0.5 group-hover:text-accent"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              </button>
            ) : null}

            <div className={`mt-5 ${isExpanded ? "mx-auto max-w-sm" : ""}`}>
              <p className="mb-2 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-3">
                {attachedLesson
                  ? "Or start from a template"
                  : "Start with a prompt"}
              </p>
              <div className="flex flex-col gap-2">
                {[
                  {
                    label: "Explain a concept step by step",
                    icon: Lightbulb,
                    prompt: "Explain a concept step by step",
                  },
                  {
                    label: "Help me make a study plan",
                    icon: CalendarDays,
                    prompt: "Help me make a study plan",
                  },
                ].map((item) => {
                  const ItemIcon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      onClick={() => {
                        setDraft(item.prompt);
                        composerRef.current?.focus();
                      }}
                      className="group flex min-h-11 items-center gap-2.5 rounded-card border border-hairline bg-raised px-3.5 py-2.5 text-left text-[13px] font-medium text-ink-1 shadow-card transition hover:border-strong-line hover:bg-[var(--color-hover)] hover:shadow-card-hover"
                    >
                      <ItemIcon
                        className="h-4 w-4 shrink-0 text-ink-3 transition group-hover:text-accent"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">{item.label}</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0 text-ink-4 opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100"
                        strokeWidth={ICON_STROKE_WIDTH}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          messages.map((message, index) => (
            <TutorMessageBubble
              key={message.id}
              message={message}
              isFirst={index === 0}
              isExpanded={isExpanded}
              isActiveStream={
                isSending && index === messages.length - 1
              }
              streamStage={
                isSending && index === messages.length - 1
                  ? tutorStreamStage
                  : null
              }
              isSpeaking={speakingMessageId === message.id}
              studyCalendarEnabled={studyCalendarEnabled}
              studyPlanWorkspaceIds={studyPlanWorkspaceIds}
              isAddingStudyPlan={addingStudyPlanMessageId === message.id}
              onToggleSpeak={toggleSpeakMessage}
              onUpdateStudyPlan={(planMessage, state) =>
                void updateStudyPlanPreview(planMessage, state)
              }
              onAddStudyPlan={(planMessage, state) =>
                void addSelectedStudyPlanEvents(planMessage, state)
              }
            />
          ))
        )}
        <div />
        </div>{/* end centering wrapper */}
      </div>

      <div
        ref={composerContainerRef}
        style={
          keyboardInset > 0 || isDockedKeyboardVisible
            ? {
                transform:
                  keyboardInset > 0
                    ? `translate3d(0, -${keyboardInset}px, 0)`
                    : undefined,
                paddingBottom: isDockedKeyboardVisible ? 4 : undefined,
              }
            : undefined
        }
        className={
          isExpanded
            ? "border-t border-hairline bg-canvas px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shell:px-6 shell:pb-5"
            : "border-t border-hairline bg-canvas p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        }
      >
        <div
          style={{
            paddingBottom: isDockedKeyboardVisible ? 0 : undefined,
          }}
          className={isExpanded ? "mx-auto max-w-2xl" : undefined}
        >
        {(attachedLesson || (availableLesson && messages.length > 0)) && (
          <div className="mb-2 flex min-w-0 items-center gap-2">
            {attachedLesson ? (
              <div className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-control border border-accent/25 bg-accent-soft pl-2.5 pr-1 py-1 text-[12px] font-medium text-accent">
                <BookOpen className="h-3.5 w-3.5 shrink-0" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <span className="truncate">{attachedLesson.title}</span>
                <button
                  type="button"
                  onClick={() => {
                    detachedLessonIdsRef.current.add(attachedLesson.id);
                    if (preserveAutoAttachRef.current?.id === attachedLesson.id) {
                      preserveAutoAttachRef.current = null;
                    }
                    void updateAttachedLesson(null);
                  }}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xs text-accent transition hover:bg-black/10 shell:h-5 shell:w-5"
                  aria-label={`Detach ${attachedLesson.title} context`}
                  title="Detach lesson context"
                >
                  <X className="h-3 w-3" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                </button>
              </div>
            ) : availableLesson ? (
              <button
                type="button"
                onClick={() => {
                  detachedLessonIdsRef.current.delete(availableLesson.id);
                  void updateAttachedLesson(availableLesson);
                }}
                title={`Attach ${availableLesson.title} to this chat`}
                className="inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-control border border-hairline bg-raised px-2.5 py-1.5 text-[12px] font-medium text-ink-2 transition hover:border-strong-line hover:bg-well hover:text-ink-1"
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-accent" strokeWidth={ICON_STROKE_WIDTH} aria-hidden="true" />
                <span className="truncate">Attach lesson: {availableLesson.title}</span>
              </button>
            ) : null}
          </div>
        )}
        {isSlashAutocompleteOpen && (
          <div
            role="listbox"
            aria-label="Tutor slash commands"
            className="mb-2 max-h-52 overflow-y-auto rounded-card border border-hairline bg-overlay p-1 shadow-overlay"
          >
            {filteredSlashCommands.map((item, index) => {
              const Icon = item.icon;
              const isHighlighted = index === clampedSlashMenuIndex;
              return (
                <button
                  key={item.command}
                  ref={(el) => {
                    slashItemRefs.current[index] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  onMouseEnter={() => setSlashMenuIndex(index)}
                  onClick={() => {
                    if (item.takesArg) {
                      setDraft(`${item.command} `);
                      composerRef.current?.focus();
                    } else {
                      setDraft(item.command);
                      window.requestAnimationFrame(() =>
                        composerRef.current?.form?.requestSubmit()
                      );
                    }
                  }}
                  className={`flex min-h-11 w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left text-[12px] text-ink-1 transition shell:min-h-0 ${
                    isHighlighted
                      ? "bg-accent-soft text-accent"
                      : "hover:bg-[var(--color-hover)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0 text-ink-3" strokeWidth={ICON_STROKE_WIDTH} />
                  <span className="shrink-0 font-mono font-medium">
                    {item.command}
                  </span>
                  <span className="truncate text-ink-3">
                    {item.description}
                  </span>
                  {isHighlighted && (
                    <span className="ml-auto hidden shrink-0 font-mono text-[10px] text-ink-3 shell:inline">
                      {item.takesArg ? "Tab / ↵" : "Tab · ↵ run"}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <form
          onSubmit={(event) => void handleSend(event)}
          className="tutor-composer flex items-end gap-1.5 rounded-card border border-hairline bg-raised p-1.5 shadow-card transition-colors focus-within:border-[var(--color-accent)]"
          style={{
            paddingBottom: isDockedKeyboardVisible ? 0 : undefined,
          }}
        >
          <textarea
            ref={composerRef}
            rows={1}
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setSlashMenuIndex(0);
            }}
            onKeyDown={(event) => {
              if (
                isSlashAutocompleteOpen &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setSlashMenuIndex(
                    (clampedSlashMenuIndex + 1) % filteredSlashCommands.length
                  );
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setSlashMenuIndex(
                    (clampedSlashMenuIndex - 1 + filteredSlashCommands.length) %
                      filteredSlashCommands.length
                  );
                  return;
                }
                if (event.key === "Tab" || event.key === "Enter") {
                  const chosen = filteredSlashCommands[clampedSlashMenuIndex];
                  if (chosen) {
                    event.preventDefault();
                    if (event.key === "Tab" || chosen.takesArg) {
                      setDraft(
                        chosen.takesArg ? `${chosen.command} ` : chosen.command
                      );
                      composerRef.current?.focus();
                    } else {
                      setDraft(chosen.command);
                      window.requestAnimationFrame(() =>
                        composerRef.current?.form?.requestSubmit()
                      );
                    }
                    return;
                  }
                }
              }
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={
              chatSettings.interactionStyle === "tutor"
                ? "Ask about a concept…"
                : "Ask anything…"
            }
            disabled={isLoadingThread}
            aria-label={
              chatSettings.interactionStyle === "tutor"
                ? "Ask tutor"
                : "Ask the AI assistant"
            }
            className="min-h-[44px] max-h-[124px] min-w-0 flex-1 resize-none select-text bg-transparent px-2 py-2 text-[16px] leading-5 text-ink-1 placeholder:text-ink-4 outline-none focus:outline-none disabled:opacity-60 shell:min-h-[36px] shell:text-[13px]"
          />
          <button
            type="button"
            onClick={toggleDictation}
            disabled={isLoadingThread || isSending}
            aria-pressed={isListening}
            aria-label={isListening ? "Stop voice input" : "Speak to tutor"}
            title={isListening ? "Stop voice input" : "Speak to tutor"}
            className={`flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control p-2 transition shell:min-h-9 shell:min-w-9 ${
              isListening
                ? "bg-[var(--color-danger-soft)] text-danger hover:brightness-95"
                : "text-ink-3 hover:bg-[var(--color-hover)] hover:text-ink-1"
            }`}
          >
            {isListening ? (
              <MicOff className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
            ) : (
              <Mic className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
            )}
          </button>
          {isSending ? (
            <button
              type="button"
              onClick={stopGeneration}
              className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control border border-[var(--color-danger-border)] bg-[var(--color-danger-soft)] p-2 text-danger transition hover:brightness-95 shell:min-h-9 shell:min-w-9"
              aria-label="Stop response"
              title="Stop response"
            >
              <Square className="h-4 w-4 fill-current" strokeWidth={ICON_STROKE_WIDTH} />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!draft.trim() || isLoadingThread}
              className="btn-tactile btn-tactile-primary flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control p-2 disabled:opacity-40 shell:min-h-9 shell:min-w-9"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" strokeWidth={ICON_STROKE_WIDTH} />
            </button>
          )}
        </form>
        {showTutorTelemetry && payloadMetrics && (
          <div
            className="mt-1.5 text-right font-mono text-[11px] tabular-nums text-ink-3"
            aria-label={`Tutor prompt uses about ${payloadMetrics.totalTokens} tokens, ${payloadMetrics.savedPercent}% saved`}
          >
            ~{payloadMetrics.totalTokens} tok · {payloadMetrics.savedPercent}% saved
          </div>
        )}
        </div>
      </div>
      {isOpen && deleteConfirmation && (
        <ConfirmDeleteModal
          title={
            deleteConfirmation.kind === "thread"
              ? "Delete tutor chat?"
              : "Clear chat history?"
          }
          itemName={
            deleteConfirmation.kind === "thread"
              ? deleteConfirmation.thread.title
              : deleteConfirmation.threadTitle
          }
          description={
            deleteConfirmation.kind === "thread"
              ? "The tutor chat and its entire saved message history will be permanently deleted."
              : "All messages and the saved conversation summary will be permanently cleared. The chat itself will remain."
          }
          impactItems={[
            { label: "Messages", value: deleteConfirmation.messageCount },
          ]}
          deleteLabel={
            deleteConfirmation.kind === "thread" ? "Delete chat" : "Clear history"
          }
          onCancel={() => setDeleteConfirmation(null)}
          onConfirm={() =>
            deleteConfirmation.kind === "thread"
              ? handleDeleteThread(deleteConfirmation.thread)
              : handleClearChat(deleteConfirmation.threadId)
          }
          onError={(error) =>
            onToast(
              `Unable to ${
                deleteConfirmation.kind === "thread" ? "delete tutor chat" : "clear tutor chat"
              }: ${errorMessage(error)}`
            )
          }
        />
      )}
    </aside>
  );
}





