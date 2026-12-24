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
