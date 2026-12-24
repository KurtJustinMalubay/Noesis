import { getDueFlashcards } from "../../db/repositories/flashcardRepo";
import { getReviewsCompletedToday, loadUserPreferences, saveUserPreferences } from "../../ai/keyStore";
import { toUserErrorMessage } from "../../utils/errors";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type UiPrefsSlice = Pick<
  NoesisState,
  "activeModal" | "isTutorOpen" | "toastMessage" | "preferences" | "setActiveModal" | "setTutorOpen" | "setPreferences" | "showToast"
>;

export const createUiPrefsSlice = (set: SetState, get: GetState): UiPrefsSlice => ({
  activeModal: "none",
  isTutorOpen: false,
  toastMessage: null,
  preferences: loadUserPreferences(),

  setActiveModal: (modal) => set({ activeModal: modal }),
  setTutorOpen: (open) => set({ isTutorOpen: open }),
  setPreferences: async (preferences) => {
    saveUserPreferences(preferences);
    set({ preferences });
    const workspaceId = get().activeWorkspaceId;
    if (workspaceId) {
      const dueCards = await getDueFlashcards(workspaceId);
      const remaining =
        preferences.dailyReviewLimit === 0
          ? dueCards.length
          : Math.max(0, preferences.dailyReviewLimit - getReviewsCompletedToday());
      set({ dueCards: dueCards.slice(0, remaining) });
    }
  },
  showToast: (msg) => {
    const message =
      msg === null || !msg.trim()
        ? msg
        : toUserErrorMessage(msg, "Something went wrong. Please try again.");
    set({ toastMessage: message });
    if (message) {
      setTimeout(() => {
        if (get().toastMessage === message) {
          set({ toastMessage: null });
        }
      }, 4000);
    }
  },
});
