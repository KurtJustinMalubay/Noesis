import { useEffect, useState, type FormEvent } from "react";
import { Camera, Flame, Shield, Trash2, Trophy, User, X } from "lucide-react";
import { useNoesisStore } from "../../../store/useNoesisStore";
import { useGamification } from "../../../hooks/useGamification";
import { getLevelProgress } from "../../../lib/gamification";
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
  const { progress, updateDailyGoal } = useGamification();
  const [name, setName] = useState(store.preferences.profileName);
  const [focus, setFocus] = useState(store.preferences.profileFocus);
  const [learningLevel, setLearningLevel] = useState(
    store.preferences.profileLearningLevel
  );
  const [avatar, setAvatar] = useState(store.preferences.profileAvatar);
  const [dailyGoal, setDailyGoal] = useState<number>(progress?.dailyGoal ?? 50);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (progress?.dailyGoal) {
      setDailyGoal(progress.dailyGoal);
    }
  }, [progress?.dailyGoal]);

  const levelInfo = getLevelProgress(progress?.xp ?? 0);
  const dailyXp = progress?.dailyXp ?? 0;
  const activeGoal = dailyGoal || 50;
  const dailyPercent = Math.min(100, Math.round((dailyXp / Math.max(1, activeGoal)) * 100));

  const dismiss = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      if (!store.preferences.profilePromptSeen) {
        await store.setPreferences({
          ...store.preferences,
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

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      void dismiss();
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    try {
      await store.setPreferences({
        ...store.preferences,
        profileName: name.trim(),
        profileFocus: focus.trim(),
        profileLearningLevel: learningLevel.trim().slice(0, 80),
        profileAvatar: avatar,
        profilePromptSeen: true,
      });
      if (progress && dailyGoal !== progress.dailyGoal) {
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
      className="w-full max-w-md rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-panel)] p-6 text-[var(--color-ink)] shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <User className="h-4 w-4" />
          </span>
          <div>
            <h2
              id="quick-profile-title"
              className="text-base font-bold text-[var(--color-ink)]"
            >
              Profile
            </h2>
            <p className="text-[11px] text-[var(--color-muted)]">
              Personalizes your study spaces, lessons, quizzes, and Tutor.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void dismiss()}
          aria-label="Close profile"
          className="rounded-lg p-1 text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {progress && (
        <div className="mt-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--color-accent-soft)] px-2.5 font-mono text-[11px] font-bold text-[var(--color-accent)]">
                <Trophy className="h-3 w-3" aria-hidden="true" />
                Lv. {levelInfo.level}
              </span>
              <span className="font-mono text-[11px] font-semibold tabular-nums text-[var(--color-ink)]">
                {progress.xp} XP
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-[var(--color-muted)]">
              <span className="inline-flex items-center gap-1 font-semibold text-[var(--color-ink)]">
                <Flame className="h-3.5 w-3.5 text-[var(--color-accent)]" aria-hidden="true" />
                {progress.streakCount}d
              </span>
              {progress.streakFreezes > 0 && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-2 py-0.5 font-mono text-[10px] font-semibold"
                  title="Streak freeze available"
                >
                  <Shield className="h-2.5 w-2.5 text-[var(--color-accent)]" aria-hidden="true" />
                  {progress.streakFreezes}
                </span>
              )}
            </div>
          </div>

          <div className="mt-2.5 space-y-1.5">
            <div className="flex items-center justify-between text-[10px] text-[var(--color-muted)]">
              <span>Next level</span>
              <span className="font-mono tabular-nums">
                {levelInfo.xpInLevel} / {levelInfo.xpNeeded} XP
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
              <div
                className="h-full rounded-full bg-[var(--color-accent)] transition-[width] duration-300"
                style={{ width: `${levelInfo.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between pt-0.5 text-[10px] text-[var(--color-muted)]">
              <span>Daily goal</span>
              <span className="font-mono tabular-nums">
                {dailyXp} / {activeGoal} XP
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--color-border)]">
              <div
                className="h-full rounded-full bg-[var(--color-success)] transition-[width] duration-300"
                style={{ width: `${dailyPercent}%` }}
              />
            </div>
          </div>
        </div>
      )}

      <div className="mt-4 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--color-border)] bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-accent)]">
            {avatar ? (
              <img
                src={avatar}
                alt="Profile picture"
                className="h-full w-full object-cover"
              />
            ) : (
              name.trim().charAt(0).toUpperCase() || <User className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-[var(--color-ink)]">
              Profile picture{" "}
              <span className="font-normal text-[var(--color-muted)]">(optional)</span>
            </span>
            <div className="mt-1 flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-2.5 py-1 text-[11px] font-semibold text-[var(--color-ink)] transition hover:bg-[var(--color-hover)]">
                <Camera className="h-3.5 w-3.5 text-[var(--color-accent)]" />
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
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--color-muted)] transition hover:bg-rose-500/10 hover:text-rose-600"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <label className="block">
          <span className="text-xs font-semibold text-[var(--color-ink)]">
            Your name
          </span>
          <input
            type="text"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Alex"
            className="mt-1.5 w-full select-text rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3.5 py-2.5 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-[var(--color-ink)]">
            What are you studying?{" "}
            <span className="font-normal text-[var(--color-muted)]">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={120}
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            placeholder="e.g. Computer Science, Biology, Spanish"
            className="mt-1.5 w-full select-text rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3.5 py-2.5 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-[var(--color-ink)]">
            Learning level{" "}
            <span className="font-normal text-[var(--color-muted)]">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={80}
            value={learningLevel}
            onChange={(event) => setLearningLevel(event.target.value)}
            placeholder="e.g. introductory, high school, university"
            className="mt-1.5 w-full select-text rounded-xl border border-[var(--color-border)] bg-[var(--color-panel-subtle)] px-3.5 py-2.5 text-sm text-[var(--color-ink)] outline-none placeholder:text-[var(--color-muted)] focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
          <span className="mt-1 block text-[10px] leading-4 text-[var(--color-muted)]">
            Noesis won't guess your age or grade.
          </span>
        </label>

        <div className="block">
          <span className="text-xs font-semibold text-[var(--color-ink)]">
            Daily XP goal
          </span>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5">
            {DAILY_GOAL_OPTIONS.map((option) => {
              const selected = dailyGoal === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setDailyGoal(option.value)}
                  className={`rounded-xl border px-2 py-2 text-center text-[11px] font-semibold transition ${
                    selected
                      ? "border-[var(--color-accent)] bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                      : "border-[var(--color-border)] bg-[var(--color-panel-subtle)] text-[var(--color-muted)] hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[10px] leading-4 text-[var(--color-muted)]">
          Saved on this device. Your name, focus, and learning level may be
          sent to your AI provider when needed.
        </p>
      </div>

      <div className="mt-5 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={isSaving}
          onClick={() => void dismiss()}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold text-[var(--color-muted)] transition hover:bg-[var(--color-hover)] hover:text-[var(--color-ink)] disabled:opacity-50"
        >
          Skip for now
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-xl bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
        >
          {isSaving ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}
