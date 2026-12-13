export type NodeStatus = "locked" | "unlocked" | "in_progress" | "mastered";
export type CanvasLayoutMode = "auto" | "free";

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
  source_citations: string | null; // JSON array string
  updated_at: number;
  archived_at: number | null;
}

export interface GraphEdge {
  workspace_id: string;
  source_id: string;
  target_id: string;
}

export interface Flashcard {
  id: string;
  node_id: string;
  front: string;
  back: string;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: number;
}

export type QuizQuestionType =
  | "mcq"
  | "true_false"
  | "multi_select"
  | "fill_blank"
  | "matching"
  | "ordering"
  | "open_ended"
  | "diagram"
  | "coding";
export type QuizDifficulty = "easy" | "medium" | "hard";
export type QuizDifficultyMode =
  | QuizDifficulty
  | "progressive"
  | "balanced";

export type QuizLanguage =
  | "auto"
  | "C"
  | "C++"
  | "C#"
  | "Python"
  | "Java"
  | "JavaScript"
  | "TypeScript"
  | "Rust"
  | "SQL"
  | "Go";

export interface QuizGenerationConfig {
  formats: QuizQuestionType[];
  count: 3 | 5 | 8 | 10 | 12;
  language: QuizLanguage;
  difficultyMode?: QuizDifficultyMode;
  formatMode?: "recommended" | "custom";
}

export interface LessonQuizBlueprint {
  recommendedFormats: QuizQuestionType[];
  diagramFocus: string;
}

export type QuizAnswer = string | number | number[];

export interface QuizGradingResult {
  id: string;
  score: number;
  passed: boolean;
  feedback: string;
  optimalSolution: string;
}

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options?: string[];
  answerIndex?: number;
  answerIndices?: number[];
  matchingPairs?: Array<{ prompt: string; answer: string }>;
  matchingOptions?: string[];
  matchingAnswerIndices?: number[];
  orderItems?: string[];
  correctOrder?: number[];
  diagram?: string;
  rubric?: string;
  referenceAnswer?: string;
  language?: string;
  starterCode?: string;
  testCases?: string[];
  hints?: string[];
  explanation: string;
  sourceNodeId: string;
  difficulty?: QuizDifficulty;
}

export interface QuizDraft {
  answers: Record<string, QuizAnswer>;
  currentQuestionIndex: number;
  difficultyMode?: QuizDifficultyMode;
  languageByQuestion?: Record<string, QuizLanguage>;
  results?: QuizGradingResult[];
  gradingAnswers?: Record<string, QuizAnswer>;
  score?: number;
}

export interface QuizRecord {
  questions: QuizQuestion[];
  config: QuizGenerationConfig;
  draft: QuizDraft;
  score: number | null;
}