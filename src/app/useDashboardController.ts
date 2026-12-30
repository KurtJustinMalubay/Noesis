import { useEffect, useState } from "react";
import {
  getDashboardSnapshot,
  type DashboardSnapshot,
} from "../db/repositories/dashboardRepo";
import { isBrowserDevPreview } from "../db/client";
import { PREVIEW_DASHBOARD_SNAPSHOT } from "../db/previewData";
import {
  AI_USAGE_UPDATED_EVENT,
  getAiUsageSummary,
  type AiUsageSummary,
} from "../ai/usage";

type MainView = "dashboard" | "graph" | "excalidraw" | "curriculum" | "calendar";

export type UseDashboardControllerArgs = {
  dbReady: boolean;
  mainView: MainView;
  workspaceCount: number;
  nodeCount: number;
  dueCardCount: number;
  curriculumTreeCount: number;
  activeModal: string | null;
};

export type UseDashboardControllerResult = {
  aiUsage: AiUsageSummary;
  dashboardSnapshot: DashboardSnapshot | null;
  isDashboardLoading: boolean;
};

export function useDashboardController({
  dbReady,
  mainView,
  workspaceCount,
  nodeCount,
  dueCardCount,
  curriculumTreeCount,
  activeModal,
}: UseDashboardControllerArgs): UseDashboardControllerResult {
  const [dashboardSnapshot, setDashboardSnapshot] =
    useState<DashboardSnapshot | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsageSummary>(() =>
    getAiUsageSummary()
  );
  const [isDashboardLoading, setIsDashboardLoading] = useState(false);

  useEffect(() => {
    const refreshAiUsage = () => setAiUsage(getAiUsageSummary());
    window.addEventListener(AI_USAGE_UPDATED_EVENT, refreshAiUsage);
    refreshAiUsage();
    return () =>
      window.removeEventListener(AI_USAGE_UPDATED_EVENT, refreshAiUsage);
  }, []);

  useEffect(() => {
    if (!dbReady || mainView !== "dashboard") return;
    if (isBrowserDevPreview()) {
      setDashboardSnapshot(PREVIEW_DASHBOARD_SNAPSHOT);
      setIsDashboardLoading(false);
      return;
    }
    let cancelled = false;
    setIsDashboardLoading(true);
    void getDashboardSnapshot()
      .then((snapshot) => {
        if (!cancelled) {
          setDashboardSnapshot(snapshot);
        }
      })
      .catch(() => {
        // Keep the previous snapshot if a transient refresh fails.
      })
      .finally(() => {
        if (!cancelled) setIsDashboardLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    dbReady,
    mainView,
    workspaceCount,
    nodeCount,
    dueCardCount,
    curriculumTreeCount,
    activeModal,
  ]);

  return { aiUsage, dashboardSnapshot, isDashboardLoading };
}
