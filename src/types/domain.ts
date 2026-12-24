/**
 * Domain type barrel.
 *
 * Prefer importing from the specific module (e.g. `./graph`, `./quiz`) in new
 * code. This barrel preserves existing `./domain` imports during the modular
 * migration.
 */
export * from "./common";
export * from "./workspace";
export * from "./curriculum";
export * from "./graph";
export * from "./lesson";
export * from "./flashcard";
export * from "./quiz";
