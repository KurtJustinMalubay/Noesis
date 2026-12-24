import { useCallback, useEffect, useRef, useState } from "react";
import { listRecentTutorThreads, type TutorThread } from "../db/repositories/tutorRepo";
import type { TutorCommandRequest } from "../features/tutor/components/TutorDrawer";

export function useTutorThreadsController(args: {
  dbReady: boolean;
  isTutorOpen: boolean;
  mainView: string;
}) {
  const { dbReady, isTutorOpen, mainView } = args;
  const [recentTutorThreads, setRecentTutorThreads] = useState<TutorThread[]>([]);
  const [tutorCommandRequest, setTutorCommandRequest] =
    useState<TutorCommandRequest | null>(null);
  const tutorCommandIdRef = useRef(0);

  const refreshRecentTutorThreads = useCallback(async () => {
    if (!dbReady) return;
    try {
      const threads = await listRecentTutorThreads(100);
      setRecentTutorThreads(threads);
    } catch {
      // Sidebar recent list is non-critical; ignore transient errors
    }
  }, [dbReady]);

  const handleTutorCommandHandled = useCallback((requestId: number) => {
    setTutorCommandRequest((current) =>
      current?.requestId === requestId ? null : current
    );
  }, []);

  useEffect(() => {
    void refreshRecentTutorThreads();
  }, [refreshRecentTutorThreads, isTutorOpen, mainView]);

  return {
    recentTutorThreads,
    tutorCommandRequest,
    setTutorCommandRequest,
    tutorCommandIdRef,
    refreshRecentTutorThreads,
    handleTutorCommandHandled,
  };
}
