import { toUserErrorMessage } from "../src/utils/errors.ts";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`ASSERTION FAILED: ${message}`);
}

assert(
  toUserErrorMessage({ message: "Permission denied" }, "Unknown error") ===
    "Permission denied",
  "uses a plain object's message"
);
assert(
  toUserErrorMessage({ error: "Request failed" }, "Unknown error") ===
    "Request failed",
  "uses a plain object's error detail"
);
assert(
  toUserErrorMessage({ code: 123 }, "Unknown error") === "Unknown error",
  "does not stringify an unknown object"
);
assert(
  toUserErrorMessage("[object Object]", "Something went wrong.") ===
    "Something went wrong.",
  "replaces the useless object string with a fallback"
);
assert(
  toUserErrorMessage(new Error("Native failure"), "Unknown error") ===
    "Native failure",
  "preserves Error messages"
);
