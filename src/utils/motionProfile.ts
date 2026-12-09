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
  const hasConstrainedMemory =
    typeof deviceMemory === "number" &&
    Number.isFinite(deviceMemory) &&
    deviceMemory > 0 &&
    deviceMemory <= 2;
  const hasConstrainedCpu =
    typeof hardwareConcurrency === "number" &&
    Number.isFinite(hardwareConcurrency) &&
    hardwareConcurrency > 0 &&
    hardwareConcurrency <= 2;

  return hasConstrainedMemory || hasConstrainedCpu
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
