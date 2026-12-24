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
export type QuizDifficultyMode = QuizDifficulty | "progressive" | "balanced";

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
