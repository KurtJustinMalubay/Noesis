import type { ReactNode } from "react";
import { MobileAppHeader } from "../shared/layout/MobileAppHeader";
import { WorkspaceSidebar } from "../features/workspace/components/WorkspaceSidebar";
import { useIsMobileShell } from "../hooks/useIsMobileShell";
import type { CurriculumTree, GraphNode, Workspace } from "../types/domain";
import type { TutorThread } from "../db/repositories/tutorRepo";
import type {
  WorkspaceDeletionSummary,
  WorkspaceProgressSummary,
} from "../db/repositories/workspaceRepo";
import type { CurriculumTreeProgressSummary } from "../db/repositories/curriculumTreeRepo";

export type AppMainView =
  | "dashboard"
  | "graph"
  | "excalidraw"
  | "curriculum"
  | "calendar";

export interface AppSidebarProps {
  // Mobile header
  mainView: AppMainView;
  isMobileMenuOpen: boolean;
  isLessonPanelOpen: boolean;
  isTutorOpen: boolean;
  activeModal: string;
  onOpenMobileNav: () => void;
  onOpenTutor?: () => void;
  selectedCurriculumTreeId: string | null;
  curriculumTrees: CurriculumTree[];
  curriculumTreeProgress: Record<string, CurriculumTreeProgressSummary>;

  // Mobile drawer/backdrop
  onCloseMobileMenu: () => void;

  // WorkspaceSidebar
  sidebarCollapsed: boolean;
  isLockedView: boolean;
  isExcalidrawActive: boolean;
  onExcalidrawSidebarSlotChange: (element: HTMLDivElement | null) => void;
  onNewExcalidrawBoard: () => void;
  hasExcalidrawLesson: boolean;
  isExcalidrawLessonOpen: boolean;
  onToggleExcalidrawLesson: () => void;
  excalidrawBoardSearchQuery: string;
  onExcalidrawBoardSearchQueryChange: (query: string) => void;
  workspaces: Workspace[];
  archivedWorkspaces: Workspace[];
  workspaceProgress: Record<string, WorkspaceProgressSummary>;
  activeWorkspaceId: string | null;
  nodes: GraphNode[];
  documentCount: number;
  openArchiveRequest: number;
  onToggleSidebar: () => void;
  onSelectWorkspace: (id: string) => Promise<void>;
  onArchiveWorkspace: (id: string) => Promise<void>;
  onToggleWorkspacePin: (id: string, pinned: boolean) => Promise<void>;
  onRestoreWorkspace: (id: string) => Promise<void>;
  onPermanentlyDeleteWorkspace: (id: string) => Promise<void>;
  onGetDeleteSummary: (id: string) => Promise<WorkspaceDeletionSummary>;
  onNewWorkspace: () => void;
  onReview: () => void;
  flashcardsEnabled: boolean;
  isDashboardActive: boolean;
  isCurriculumActive: boolean;
  onNavigate: (view: AppMainView) => void;
  studyCalendarEnabled: boolean;
  excalidrawEnabled: boolean;
  archivedCurriculumTrees: CurriculumTree[];
  onSelectCurriculumTree: (id: string) => void;
  onToggleCurriculumTreePin: (id: string, pinned: boolean) => Promise<void>;
  onRenameCurriculumTree: (id: string, title: string) => Promise<void>;
  onArchiveCurriculumTree: (id: string) => Promise<void>;
  onRestoreCurriculumTree: (id: string) => Promise<void>;
  onDeleteArchivedCurriculumTree: (id: string) => Promise<void>;
  onNewCurriculumMap: () => void;
  onNewChat: () => void;
  appearanceMode: "light" | "dark";
  onToggleAppearanceMode: () => void;
  recentTutorThreads: TutorThread[];
  onToggleTutorThreadPin: (threadId: string, pinned: boolean) => Promise<void>;
  onSelectTutorThread: (thread: TutorThread) => void;
  onVault: () => void;
  onSettings: () => void;
  onEditProfile: () => void;
  profileName: string;
  profileFocus: string;
  profileAvatar: string;
  onToast: (message: string) => void;
}

export function AppSidebar({
  mainView,
  isMobileMenuOpen,
  isLessonPanelOpen,
  isTutorOpen,
  activeModal,
  onOpenMobileNav,
  onOpenTutor,
  selectedCurriculumTreeId,
  curriculumTrees,
  curriculumTreeProgress,
  onCloseMobileMenu,
  sidebarCollapsed,
  isLockedView,
  isExcalidrawActive,
  onExcalidrawSidebarSlotChange,
  onNewExcalidrawBoard,
  hasExcalidrawLesson,
  isExcalidrawLessonOpen,
  onToggleExcalidrawLesson,
  excalidrawBoardSearchQuery,
  onExcalidrawBoardSearchQueryChange,
  workspaces,
  archivedWorkspaces,
  workspaceProgress,
  activeWorkspaceId,
  nodes,
  documentCount,
  openArchiveRequest,
  onToggleSidebar,
  onSelectWorkspace,
  onArchiveWorkspace,
  onToggleWorkspacePin,
  onRestoreWorkspace,
  onPermanentlyDeleteWorkspace,
  onGetDeleteSummary,
  onNewWorkspace,
  onReview,
  flashcardsEnabled,
  isDashboardActive,
  isCurriculumActive,
  onNavigate,
  studyCalendarEnabled,
  excalidrawEnabled,
  archivedCurriculumTrees,
  onSelectCurriculumTree,
  onToggleCurriculumTreePin,
  onRenameCurriculumTree,
  onArchiveCurriculumTree,
  onRestoreCurriculumTree,
  onDeleteArchivedCurriculumTree,
  onNewCurriculumMap,
  onNewChat,
  appearanceMode,
  onToggleAppearanceMode,
  recentTutorThreads,
  onToggleTutorThreadPin,
  onSelectTutorThread,
  onVault,
  onSettings,
  onEditProfile,
  profileName,
  profileFocus,
  profileAvatar,
  onToast,
}: AppSidebarProps) {
  const isMobileShell = useIsMobileShell();
  const mobileHeaderCenterContent: ReactNode = undefined;

  return (
    <>
      <MobileAppHeader
        title={
          mainView === "dashboard"
            ? "Home"
            : mainView === "calendar"
              ? "Calendar"
              : mainView === "curriculum"
                ? "Learn"
                : mainView === "excalidraw"
                  ? "Excalidraw"
                  : "Study"
        }
        visible={
          !isMobileMenuOpen &&
          !isLessonPanelOpen &&
          !isExcalidrawLessonOpen &&
          !isTutorOpen &&
          activeModal === "none"
        }
        onOpenNav={onOpenMobileNav}
        onOpenTutor={onOpenTutor}
        centerContent={mobileHeaderCenterContent}
      />
      <WorkspaceSidebar
        collapsed={isMobileShell ? false : sidebarCollapsed}
        mobileOpen={isMobileMenuOpen}
        isLockedView={isLockedView}
        isExcalidrawActive={isExcalidrawActive}
        onExcalidrawSidebarSlotChange={onExcalidrawSidebarSlotChange}
        onNewExcalidrawBoard={onNewExcalidrawBoard}
        hasExcalidrawLesson={hasExcalidrawLesson}
        isExcalidrawLessonOpen={isExcalidrawLessonOpen}
        onToggleExcalidrawLesson={onToggleExcalidrawLesson}
        excalidrawBoardSearchQuery={excalidrawBoardSearchQuery}
        onExcalidrawBoardSearchQueryChange={onExcalidrawBoardSearchQueryChange}
        workspaces={workspaces}
        archivedWorkspaces={archivedWorkspaces}
        workspaceProgress={workspaceProgress}
        activeWorkspaceId={activeWorkspaceId}
        nodes={nodes}
        documentCount={documentCount}
        openArchiveRequest={openArchiveRequest}
        onToggle={() => {
          if (isMobileMenuOpen) onCloseMobileMenu();
          else onToggleSidebar();
        }}
        onSelect={onSelectWorkspace}
        onArchive={onArchiveWorkspace}
        onToggleWorkspacePin={onToggleWorkspacePin}
        onRestore={onRestoreWorkspace}
        onPermanentlyDelete={onPermanentlyDeleteWorkspace}
        onGetDeleteSummary={onGetDeleteSummary}
        onNewWorkspace={onNewWorkspace}
        onReview={onReview}
        flashcardsEnabled={flashcardsEnabled}
        isDashboardActive={isDashboardActive}
        isCurriculumActive={isCurriculumActive}
        currentView={mainView}
        onNavigate={onNavigate}
        studyCalendarEnabled={studyCalendarEnabled}
        excalidrawEnabled={excalidrawEnabled}
        curriculumTrees={curriculumTrees}
        archivedCurriculumTrees={archivedCurriculumTrees}
        curriculumTreeProgress={curriculumTreeProgress}
        selectedCurriculumTreeId={selectedCurriculumTreeId}
        onSelectCurriculumTree={onSelectCurriculumTree}
        onToggleCurriculumTreePin={onToggleCurriculumTreePin}
        onRenameCurriculumTree={onRenameCurriculumTree}
        onArchiveCurriculumTree={onArchiveCurriculumTree}
        onRestoreCurriculumTree={onRestoreCurriculumTree}
        onDeleteArchivedCurriculumTree={onDeleteArchivedCurriculumTree}
        onNewCurriculumMap={onNewCurriculumMap}
        onNewChat={onNewChat}
        appearanceMode={appearanceMode}
        onToggleAppearanceMode={onToggleAppearanceMode}
        recentTutorThreads={recentTutorThreads}
        onToggleTutorThreadPin={onToggleTutorThreadPin}
        onSelectTutorThread={onSelectTutorThread}
        onVault={onVault}
        onSettings={onSettings}
        onEditProfile={onEditProfile}
        profileName={profileName}
        profileFocus={profileFocus}
        profileAvatar={profileAvatar}
        onToast={onToast}
      />
      <button
        type="button"
        className="mobile-sidebar-backdrop"
        aria-hidden="true"
        tabIndex={-1}
        onClick={onCloseMobileMenu}
      />
    </>
  );
}
