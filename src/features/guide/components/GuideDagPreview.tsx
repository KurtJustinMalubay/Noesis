import { DagCanvas } from '../../canvas/components/DagCanvas';
import type { GraphEdge, GraphNode } from '../../../types/domain';
import type { UserPreferences } from '../../../ai/keyStore';

const GUIDE_NODES: GraphNode[] = [
  {
    id: "guide-foundation",
    workspace_id: "guide-preview",
    title: "Learning science",
    summary_hint: "How people learn and remember",
    status: "unlocked",
    mastery_score: 0,
    in_degree_unmastered: 0,
    layer_index: 0,
    pos_x: 147,
    pos_y: 0,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-attention",
    workspace_id: "guide-preview",
    title: "Attention",
    summary_hint: "Focus and distractions",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 1,
    layer_index: 1,
    pos_x: 0,
    pos_y: 206,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-memory",
    workspace_id: "guide-preview",
    title: "Working memory",
    summary_hint: "How we hold information in mind",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 1,
    layer_index: 1,
    pos_x: 294,
    pos_y: 206,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
  {
    id: "guide-recall",
    workspace_id: "guide-preview",
    title: "Active recall",
    summary_hint: "Practice retrieving what you learned",
    status: "locked",
    mastery_score: 0,
    in_degree_unmastered: 2,
    layer_index: 2,
    pos_x: 147,
    pos_y: 412,
    is_hydrated: 0,
    lesson_markdown: null,
    mermaid_diagram: null,
    source_citations: null,
    updated_at: 0,
    archived_at: null,
  },
];

const GUIDE_EDGES: GraphEdge[] = [
  { workspace_id: "guide-preview", source_id: "guide-foundation", target_id: "guide-attention" },
  { workspace_id: "guide-preview", source_id: "guide-foundation", target_id: "guide-memory" },
  { workspace_id: "guide-preview", source_id: "guide-attention", target_id: "guide-recall" },
  { workspace_id: "guide-preview", source_id: "guide-memory", target_id: "guide-recall" },
];

export function GuideDagPreview({
  showDots,
  edgeRouting,
  nodeDensity,
}: {
  showDots: boolean;
  edgeRouting: UserPreferences["edgeRouting"];
  nodeDensity: UserPreferences["nodeDensity"];
}) {
  return (
    <div
      aria-hidden="true"
      inert
      className="pointer-events-none h-full min-h-[440px] w-full overflow-hidden [&_[data-canvas-toolbar]]:hidden"
    >
      <DagCanvas
        workspaceId={null}
        isNativeFullscreen={false}
        nodes={GUIDE_NODES}
        edges={GUIDE_EDGES}
        layoutMode="auto"
        selectedNodeId={null}
        showDots={showDots}
        edgeRouting={edgeRouting}
        nodeDensity={nodeDensity}
        quizNodeIds={new Set()}
        canUndo={false}
        canRedo={false}
        onSelectNode={() => {}}
        onSetLayoutMode={async () => {}}
        onMoveNode={async () => {}}
        onRealignGrid={async () => {}}
        onAddNode={async () => "guide-preview"}
        onEditNode={async () => {}}
        onArchiveNode={async () => {}}
        onRestoreArchivedNode={async () => {}}
        onPermanentlyDeleteArchivedNode={async () => {}}
        onConnectNodes={async () => {}}
        onDisconnectNodes={async () => {}}
        onUndo={async () => {}}
        onRedo={async () => {}}
        onToast={() => {}}
      />
    </div>
  );
}
