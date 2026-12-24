import { lazy } from "react";

const loadLessonReader = () => import("../features/lesson/components/LessonReader");
const loadTutorDrawer = () => import("../features/tutor/components/TutorDrawer");
const loadModals = () => import("../features/modals/components/Modals");
const loadExcalidrawWorkspace = () =>
  import("../features/excalidraw/components/ExcalidrawWorkspace");

export const LazyLessonReader = lazy(() =>
  loadLessonReader().then((module) => ({
    default: module.LessonReader,
  }))
);

export const LazyTutorDrawer = lazy(() =>
  loadTutorDrawer().then((module) => ({
    default: module.TutorDrawer,
  }))
);

export const LazyExcalidrawWorkspace = lazy(() =>
  loadExcalidrawWorkspace().then((module) => ({
    default: module.ExcalidrawWorkspace,
  }))
);

export function preloadAppViews() {
  return Promise.all([
    loadLessonReader(),
    loadTutorDrawer(),
    loadModals(),
    loadExcalidrawWorkspace(),
  ]);
}
