/**
 * Converts unknown thrown values into a clean, user-safe error string.
 */
export function toUserErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  if (typeof error === "string" && error.trim()) {
    const message = error.trim();
    return message === "[object Object]" ||
      message === "Error: [object Object]"
      ? fallback
      : error;
  }
  if (typeof error === "object" && error !== null) {
    const details = error as Record<string, unknown>;
    for (const key of ["message", "error", "detail"]) {
      const value = details[key];
      if (typeof value === "string" && value.trim()) {
        return value;
      }
    }
  }
  return fallback;
}
