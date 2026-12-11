export const EXCALIDRAW_PLUGIN_ID = "excalidraw";
export const FLASHCARDS_PLUGIN_ID = "flashcards";
export const KOKORO_TTS_PLUGIN_ID = "kokoro-tts";
export const AI_USAGE_PLUGIN_ID = "ai-usage";
export const STUDY_CALENDAR_PLUGIN_ID = "study-calendar";
export const DRAWIO_PLUGIN_ID = "drawio";

export const BUILT_IN_PLUGINS = [
  {
    id: EXCALIDRAW_PLUGIN_ID,
    name: "Excalidraw",
    description:
      "Create boards for a study space or concept.",
    defaultEnabled: true,
  },
  {
    id: FLASHCARDS_PLUGIN_ID,
    name: "Flashcards",
    description:
      "Create, edit, and review lesson flashcards. Disabling hides these tools but keeps saved cards.",
    defaultEnabled: true,
  },
  {
    id: KOKORO_TTS_PLUGIN_ID,
    name: "Kokoro voice (neural TTS)",
    description:
      "Optional offline neural voice for reading lessons, tutor replies, and quizzes. Download the voice model (~95 MB) in Settings → Voice & Audio.",
    defaultEnabled: false,
  },
  {
    id: AI_USAGE_PLUGIN_ID,
    name: "AI usage",
    description:
      "Show this month's AI requests and token totals on the dashboard. Usage stays on this device.",
    defaultEnabled: true,
  },
  {
    id: STUDY_CALENDAR_PLUGIN_ID,
    name: "Study calendar",
    description:
      "Plan exams, deadlines, quizzes, and study sessions in your local calendar. Disabled by default.",
    defaultEnabled: false,
  },
  {
    id: DRAWIO_PLUGIN_ID,
    name: "Draw.io diagram editor",
    description:
      "Use the full offline Draw.io editor for visual quiz diagrams. Its runtime is downloaded only when you choose.",
    defaultEnabled: false,
  },
] as const;

export type BuiltInPluginId = (typeof BUILT_IN_PLUGINS)[number]["id"];

export function isBuiltInPluginId(value: string): value is BuiltInPluginId {
  return BUILT_IN_PLUGINS.some((plugin) => plugin.id === value);
}
