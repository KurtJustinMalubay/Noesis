export interface LessonPage {
  node_id: string;
  page_index: number;
  title: string;
  markdown: string;
  mermaid_diagram: string | null;
  created_at: number;
}

export interface LessonOutlinePage {
  title: string;
  summary: string;
}

export interface LessonOutline {
  summary: string;
  pages: LessonOutlinePage[];
}
