import { useEffect, useState, type FormEvent } from "react";
import { Camera, Trash2, User, X } from "lucide-react";
import { useNoesisStore } from "../../../components/../store/useNoesisStore";
import { toUserErrorMessage } from "../../../components/../utils/errors";
import { processProfileAvatarFile } from "../../../components/../utils/profileAvatar";

export interface QuickProfileModalProps {
  onClose: () => void;
  onToast: (msg: string) => void;
}

export function QuickProfileModal({ onClose, onToast }: QuickProfileModalProps) {
  const store = useNoesisStore();
  const [name, setName] = useState(store.preferences.profileName);
  const [focus, setFocus] = useState(store.preferences.profileFocus);
  const [learningLevel, setLearningLevel] = useState(
    store.preferences.profileLearningLevel
  );
  const [avatar, setAvatar] = useState(store.preferences.profileAvatar);
  const [isSaving, setIsSaving] = useState(false);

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
      className="w-full max-w-md rounded-[var(--radius-card)] border border-[#e1dfd9] bg-white p-6 shadow-[0_24px_70px_rgba(27,39,47,0.2)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--color-accent-soft)] text-[var(--color-accent)]">
            <User className="h-4 w-4" />
          </span>
          <div>
            <h2
              id="quick-profile-title"
              className="text-base font-bold text-[#2c414f]"
            >
              Quick profile
            </h2>
            <p className="text-[11px] text-slate-500">
              Personalizes your study spaces, lessons, quizzes, and Tutor.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void dismiss()}
          aria-label="Close profile setup"
          className="rounded-lg p-1 text-slate-400 transition hover:bg-[#f3f2ee] hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-5 space-y-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#dedfdc] bg-[var(--color-accent-soft)] text-sm font-bold text-[var(--color-accent)]">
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
            <span className="block text-xs font-semibold text-slate-700">
              Profile picture{" "}
              <span className="font-normal text-slate-400">(optional)</span>
            </span>
            <div className="mt-1 flex items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#dedfdc] bg-[#fbfaf8] px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-[#f3f2ee]">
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
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-500 transition hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-3 w-3" />
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700">
            Your name
          </span>
          <input
            type="text"
            autoFocus
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Alex"
            className="mt-1.5 w-full select-text rounded-xl border border-[#dedfdc] bg-[#fbfaf8] px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
        </label>

        <label className="block">
          <span className="text-xs font-semibold text-slate-700">
            What are you studying?{" "}
            <span className="font-normal text-slate-400">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={120}
            value={focus}
            onChange={(event) => setFocus(event.target.value)}
            placeholder="e.g. Computer Science, Biology, Spanish"
            className="mt-1.5 w-full select-text rounded-xl border border-[#dedfdc] bg-[#fbfaf8] px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
        </label>
        <label className="block">
          <span className="text-xs font-semibold text-slate-700">
            Learning level{" "}
            <span className="font-normal text-slate-400">(optional)</span>
          </span>
          <input
            type="text"
            maxLength={80}
            value={learningLevel}
            onChange={(event) => setLearningLevel(event.target.value)}
            placeholder="e.g. introductory, high school, university"
            className="mt-1.5 w-full select-text rounded-xl border border-[#dedfdc] bg-[#fbfaf8] px-3.5 py-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-[var(--color-accent)] focus:ring-2 focus:ring-[var(--color-accent-soft)]"
          />
          <span className="mt-1 block text-[10px] leading-4 text-slate-500">
            Noesis won't guess your age or grade.
          </span>
        </label>
        <p className="text-[10px] leading-4 text-slate-500">
          Saved on this device. Your name, focus, and learning level may be
          sent to your AI provider when needed.
        </p>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2">
        <button
          type="button"
          disabled={isSaving}
          onClick={() => void dismiss()}
          className="rounded-xl px-3.5 py-2 text-xs font-semibold text-slate-500 transition hover:bg-[#f3f2ee] hover:text-slate-700 disabled:opacity-50"
        >
          Skip for now
        </button>
        <button
          type="submit"
          disabled={isSaving}
          className="rounded-xl bg-[var(--color-accent-button)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-95 disabled:opacity-50"
        >
          {isSaving ? "Savingâ€¦" : "Save profile"}
        </button>
      </div>
    </form>
  );
}

