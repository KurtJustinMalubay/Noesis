export interface MotionCapabilities {
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

export type MotionProfile = "standard" | "efficient";

export function getCurrentMotionProfile(): MotionProfile {
  return typeof document !== "undefined" &&
    document.documentElement.dataset.motionProfile === "efficient"
    ? "efficient"
    : "standard";
}

export function getMotionProfile({
  deviceMemory,
  hardwareConcurrency,
}: MotionCapabilities): MotionProfile {
  const hasKnownMemory =
    typeof deviceMemory === "number" &&
    Number.isFinite(deviceMemory) &&
    deviceMemory > 0;
  const hasKnownConcurrency =
    typeof hardwareConcurrency === "number" &&
    Number.isFinite(hardwareConcurrency) &&
    hardwareConcurrency > 0;
  const hasConstrainedMemory =
    hasKnownMemory &&
    deviceMemory <= 2;
  const hasConstrainedCpu =
    hasKnownConcurrency &&
    hardwareConcurrency <= 2;

  return hasConstrainedMemory ||
    hasConstrainedCpu ||
    !hasKnownMemory ||
    !hasKnownConcurrency
    ? "efficient"
    : "standard";
}

export function getMotionDuration(
  duration: number,
  profile = getCurrentMotionProfile()
): number {
  return profile === "efficient"
    ? Math.round(duration * 0.75)
    : duration;
}

export function shouldReduceMotion(): boolean {
  return (
    (typeof document !== "undefined" &&
      document.documentElement.dataset.reducedMotion === "true") ||
    (typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true)
  );
}
