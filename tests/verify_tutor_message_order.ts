import { compareTutorMessageOrder } from "../src/db/repositories/tutorMessageOrder.ts";

const sameTimestamp = [
  { id: "000-assistant", role: "assistant" as const, created_at: 100 },
  { id: "zzz-user", role: "user" as const, created_at: 100 },
];
const orderedTurn = [...sameTimestamp].sort(compareTutorMessageOrder);

if (orderedTurn.map((message) => message.role).join(",") !== "user,assistant") {
  throw new Error("Tutor replies must follow user messages with equal timestamps.");
}

const chronological = [
  { id: "later", role: "user" as const, created_at: 101 },
  ...sameTimestamp,
].sort(compareTutorMessageOrder);

if (
  chronological.map((message) => message.id).join(",") !==
  "zzz-user,000-assistant,later"
) {
  throw new Error("Tutor messages should sort by timestamp, then turn role.");
}

console.log("✓ Tutor message ordering tests passed.");
