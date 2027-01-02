import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  Flame,
  Shield,
  Trash2,
  Trophy,
  UserRound,
  X,
} from "lucide-react";
import { useNoesisStore } from "../../../store/useNoesisStore";
import { useGamification } from "../../../hooks/useGamification";
import { useCalmMode } from "../../../lib/calmMode";
import { getLevelProgress } from "../../../lib/gamification";
import { Button } from "../../../shared/ui/Button";
import { ICON_STROKE_WIDTH } from "../../../shared/ui/Icon";
import { toUserErrorMessage } from "../../../utils/errors";
import { processProfileAvatarFile } from "../../../utils/profileAvatar";

export interface QuickProfileModalProps {
  onClose: () => void;
  onToast: (msg: string) => void;
}

const DAILY_GOAL_OPTIONS = [
  { value: 20, label: "Casual · 20 XP" },
  { value: 50, label: "Regular · 50 XP" },
  { value: 100, label: "Intense · 100 XP" },
] as const;

export function QuickProfileModal({ onClose, onToast }: QuickProfileModalProps) {
  const store = useNoesisStore();
  const calmMode = useCalmMode();
  const { progress, updateDailyGoal } = useGamification();
  const [name, setName] = useState(store.preferences.profileName);
  const [focus, setFocus] = useState(store.preferences.profileFocus);
  const [learningLevel, setLearningLevel] = useState(
    store.preferences.profileLearningLevel
  );
  const [avatar, setAvatar] = useState(store.preferences.profileAvatar);
  const [dailyGoal, setDailyGoal] = useState<number>(progress?.dailyGoal ?? 50);
  const [isSaving, setIsSaving] = useState(false);
  const isSavingRef = useRef(isSaving);
  isSavingRef.current = isSaving;

  useEffect(() => {
    if (progress?.dailyGoal) {
      setDailyGoal(progress.dailyGoal);
    }
  }, [progress?.dailyGoal]);

  const levelInfo = getLevelProgress(progress?.xp ?? 0);
  const dailyXp = progress?.dailyXp ?? 0;
  const activeGoal = dailyGoal || 50;
  const dailyPercent = Math.min(
    100,
    Math.round((dailyXp / Math.max(1, activeGoal)) * 100)
  );

  const dismiss = async () => {
    if (isSavingRef.current) return;
    setIsSaving(true);
    try {
      const current = useNoesisStore.getState().preferences;
      if (!current.profilePromptSeen) {
        await store.setPreferences({
          ...current,
          profilePromptSeen: true,
        });
      }
    } catch {
      // Non-fatal if persistence fails on skip
    } finally {
      setIsSaving(false);
      onClose();
    }
  };

  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      void dismissRef.current();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [onClose]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      const current = useNoesisStore.getState().preferences;
      await store.setPreferences({
        ...current,
        profileName: name.trim(),
        profileFocus: focus.trim(),
        profileLearningLevel: learningLevel.trim().slice(0, 80),
        profileAvatar: avatar,
        profilePromptSeen: true,
      });
      if (!calmMode && progress && dailyGoal !== progress.dailyGoal) {
        await updateDailyGoal(dailyGoal);
      }
      onToast("Profile saved.");
      onClose();
    } catch (error) {
      onToast(toUserErrorMessage(error, "Couldn't save profile."));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-profile-title"
      onSubmit={(event) => void handleSubmit(event)}
      className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-sheet border border-hairline bg-overlay text-ink-1 shadow-overlay shell:rounded-modal"
    >
      <header className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-5 py-4 shell:px-6">
        <div className="min-w-0">
          <h2
            id="quick-profile-title"
            className="font-serif text-[22px] font-medium leading-tight tracking-[-0.02em] text-ink-1"
          >
            Profile
          </h2>
          <p className="mt-0.5 text-[12px] text-ink-3">
            Used to tailor lessons, quizzes, and Tutor.
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => void dismiss()}
          aria-label="Close profile"
        >
          <X
            className="h-4 w-4"
            strokeWidth={ICON_STROKE_WIDTH}
            aria-hidden="true"
          />
        </Button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4 shell:px-6">
        {!calmMode && progress && (
          <div className="border-b border-hairline pb-4">
            <div className="flex items-center justify-between gap-3 text-[13px]">
              <div className="flex items-center gap-2 font-mono tabular-nums">
                <span className="inline-flex items-center gap-1.5 font-medium text-ink-1">
                  <Trophy
                    className="h-3.5 w-3.5 text-ink-3"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  Lv. {levelInfo.level}
                </span>
                <span className="text-ink-3">·</span>
                <span className="text-ink-2">{progress.xp} XP</span>
              </div>
              <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums text-ink-2">
                <span className="inline-flex items-center gap-1 text-ink-1">
                  <Flame
                    className="h-3.5 w-3.5 text-accent"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  {progress.streakCount}d
                </span>
                {progress.streakFreezes > 0 && (
                  <span
                    className="inline-flex items-center gap-1 text-ink-2"
                    title="Streak freeze available"
                  >
                    <Shield
                      className="h-3.5 w-3.5 text-ink-3"
                      strokeWidth={ICON_STROKE_WIDTH}
                      aria-hidden="true"
                    />
                    {progress.streakFreezes}
                  </span>
                )}
              </div>
            </div>

            <div className="mt-3 space-y-2.5">
              <div>
                <div className="mb-1 flex items-center justify-between text-[12px] text-ink-3">
                  <span>Next level</span>
                  <span className="font-mono tabular-nums">
                    {levelInfo.xpInLevel}/{levelInfo.xpNeeded} XP
                  </span>
                </div>
                <div className="h-[2px] w-full overflow-hidden rounded-xs bg-hairline">
                  <div
                    className="h-full bg-accent transition-[width] duration-300"
                    style={{ width: `${levelInfo.percent}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[12px] text-ink-3">
                  <span>Daily goal</span>
                  <span className="font-mono tabular-nums">
                    {dailyXp}/{activeGoal} XP
                  </span>
                </div>
                <div className="h-[2px] w-full overflow-hidden rounded-xs bg-hairline">
                  <div
                    className="h-full bg-success transition-[width] duration-300"
                    style={{ width: `${dailyPercent}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-hairline bg-well text-sm font-medium text-ink-2">
            {avatar ? (
              <img
                src={avatar}
                alt="Profile picture"
                className="h-full w-full object-cover"
              />
            ) : (
              name.trim().charAt(0).toUpperCase() || (
                <UserRound
                  className="h-4 w-4"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
              )
            )}
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-[13px] font-medium text-ink-1">
              Profile picture{" "}
              <span className="font-normal text-ink-3">(optional)</span>
            </span>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <label className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-control border border-strong-line bg-raised px-2.5 py-1 text-[12px] font-medium text-ink-1 transition-colors hover:bg-[var(--color-hover)]">
                <Camera
                  className="h-3.5 w-3.5 text-ink-3"
                  strokeWidth={ICON_STROKE_WIDTH}
                  aria-hidden="true"
                />
                {avatar ? "Change photo" : "Upload photo"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    void processProfileAvatarFile(file)
                      .then((dataUrl) => setAvatar(dataUrl))
                      .catch((error: unknown) =>
                        onToast(
                          toUserErrorMessage(
                            error,
                            "Couldn't load profile picture."
                          )
                        )
                      );
                  }}
                />
              </label>
              {avatar && (
                <button
                  type="button"
                  onClick={() => setAvatar("")}
                  className="inline-flex min-h-9 items-center gap-1 rounded-control px-2 py-1 text-[12px] font-medium text-ink-3 transition-colors hover:bg-[var(--color-danger-soft)] hover:text-danger"
                >
                  <Trash2
                    className="h-3.5 w-3.5"
                    strokeWidth={ICON_STROKE_WIDTH}
                    aria-hidden="true"
                  />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <label className="block">
          <span className="text-[13px] font-medium text-ink-1">
            Your name
          </span>
          <input
            type="text"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Alex"
            className="mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[14px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
          />
        </label>

        <label className="block">
          <span className="text-[13px] font-medium text-ink-1">
            What are you studying?{" "}
            <span className="font-normal text-ink-3">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={120}
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            placeholder="e.g. Computer Science, Biology, Spanish"
            className="mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[14px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
          />
        </label>

        <label className="block">
          <span className="text-[13px] font-medium text-ink-1">
            Learning level{" "}
            <span className="font-normal text-ink-3">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={80}
            value={learningLevel}
            onChange={(event) => setLearningLevel(event.target.value)}
            placeholder="e.g. introductory, high school, university"
            className="mt-1.5 w-full select-text rounded-control border border-hairline bg-well px-3 py-2 text-[14px] text-ink-1 outline-none placeholder:text-ink-3 focus:border-[var(--color-accent)]"
          />
          <span className="mt-1 block text-[12px] leading-4 text-ink-3">
            Noesis won’t guess your age or grade.
          </span>
        </label>

        {!calmMode && (
          <div className="block">
            <span className="text-[13px] font-medium text-ink-1">
              Daily XP goal
            </span>
            <div
              className="mt-1.5 grid grid-cols-3 gap-0.5 rounded-control border border-hairline bg-well p-0.5"
              role="group"
              aria-label="Daily XP goal"
            >
              {DAILY_GOAL_OPTIONS.map((option) => {
                const selected = dailyGoal === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setDailyGoal(option.value)}
                    className={`min-h-11 rounded-control px-1.5 py-1.5 text-center text-[12px] font-medium transition-colors shell:min-h-8 shell:px-2 ${
                      selected
                        ? "border border-hairline bg-raised text-ink-1"
                        : "border border-transparent text-ink-3 hover:text-ink-1"
                    }`}
                  >
                    <span className="flex flex-col leading-tight shell:inline">
                      <span>{option.label.split(" · ")[0]}</span>
                      <span className="hidden shell:inline"> · </span>
                      <span className="text-[11px] text-ink-3 shell:text-[12px] shell:text-inherit">
                        {option.label.split(" · ")[1]}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <p className="text-[12px] leading-4 text-ink-3">
          Saved on this device. Your name, focus, and learning level may be sent to your AI provider when needed.
        </p>
      </div>

      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline bg-overlay px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shell:px-6 shell:py-3.5">
        <Button
          variant="ghost"
          disabled={isSaving}
          onClick={() => void dismiss()}
        >
          Skip for now
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={isSaving}
        >
          {isSaving ? "Saving…" : "Save profile"}
        </Button>
      </footer>
    </form>
  );
}
