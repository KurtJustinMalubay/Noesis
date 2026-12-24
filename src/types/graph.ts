import type { NodeStatus } from "./common";

export interface GraphNode {
  id: string;
  workspace_id: string;
  title: string;
  summary_hint: string;
  status: NodeStatus;
  mastery_score: number;
  in_degree_unmastered: number;
  layer_index: number;
  pos_x: number;
  pos_y: number;
  is_hydrated: number; // 0 = skeleton only, 1 = lesson & flashcards fetched
  lesson_markdown: string | null;
  mermaid_diagram: string | null;
  quiz_blueprint_json?: string | null;
  lesson_outline_json?: string | null;
  source_citations: string | null; // JSON array string
  updated_at: number;
  archived_at: number | null;
}

export interface GraphEdge {
  workspace_id: string;
  source_id: string;
  target_id: string;
}
