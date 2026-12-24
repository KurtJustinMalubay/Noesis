import { create } from "zustand";
import { createWorkspaceSlice } from "./slices/workspaceSlice";
import { createLessonSlice } from "./slices/lessonSlice";
import { createGraphSlice } from "./slices/graphSlice";
import { createDocumentsSlice } from "./slices/documentsSlice";
import { createUiPrefsSlice } from "./slices/uiPrefsSlice";
import { createFlashcardSlice } from "./slices/flashcardSlice";
import { createQuizSlice } from "./slices/quizSlice";

import type { ActiveModal, GraphSnapshot, LessonRetryTarget, NoesisState } from "./storeTypes";
export type { ActiveModal, GraphSnapshot, LessonRetryTarget, NoesisState };


export const useNoesisStore = create<NoesisState>((set, get) => ({
  nodes: [],
  nodeIndex: new Map(),
  edges: [],
  selectedNodeId: null,
  undoStack: [],
  redoStack: [],


  ...createWorkspaceSlice(set, get),

  ...createGraphSlice(set, get),

  ...createLessonSlice(set, get),

  ...createFlashcardSlice(set, get),
  ...createQuizSlice(set, get),

  ...createDocumentsSlice(set, get),
  ...createUiPrefsSlice(set, get),
}));