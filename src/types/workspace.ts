import type { CanvasLayoutMode } from "./common";

export interface Workspace {
  id: string;
  title: string;
  root_domain: string;
  layout_mode: CanvasLayoutMode;
  created_at: number;
  updated_at: number;
  archived_at: number | null;
  pinned_at: number | null;
}
