export type TutorMessageRole = "user" | "assistant";

export interface TutorMessageOrderKey {
  id: string;
  role: TutorMessageRole;
  created_at: number;
}

export function tutorMessageRoleOrder(role: TutorMessageRole): number {
  return role === "user" ? 0 : 1;
}

export function compareTutorMessageOrder(
  left: TutorMessageOrderKey,
  right: TutorMessageOrderKey
): number {
  if (left.created_at !== right.created_at) {
    return left.created_at - right.created_at;
  }

  const roleDifference =
    tutorMessageRoleOrder(left.role) - tutorMessageRoleOrder(right.role);
  if (roleDifference !== 0) return roleDifference;

  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}
