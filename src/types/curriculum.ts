import type { CanvasLayoutMode } from "./common";

export interface CurriculumTree {
  id: string;
  title: string;
  layout_mode: CanvasLayoutMode;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  pinned_at: number | null;
}

export interface CurriculumTreeNode {
  id: string;
  tree_id: string;
  workspace_id: string | null;
  title: string;
  summary_hint: string;
  group_title: string;
  layer_index: number;
  pos_x: number;
  pos_y: number;
}

export interface CurriculumTreeEdge {
  tree_id: string;
  source_id: string;
  target_id: string;
}
