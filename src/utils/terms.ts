export const CURRENT_TERMS_VERSION = "2026-12-10";

export function hasAcceptedCurrentTerms(
  acceptedVersion: string | null,
  currentVersion = CURRENT_TERMS_VERSION
): boolean {
  return acceptedVersion === currentVersion;
}
