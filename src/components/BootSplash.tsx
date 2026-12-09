import { useEffect, useRef, useState, type TransitionEvent } from "react";
import noesisLogo from "../assets/noesis-plain.png";
import {
  getMotionDuration,
  shouldReduceMotion,
} from "../utils/motionProfile";

const MINIMUM_DISPLAY_MS = 550;
const EXIT_FALLBACK_MS = 320;

interface BootSplashProps {
  ready: boolean;
  status?: string;
}

export function BootSplash({ ready, status }: BootSplashProps) {
  const [isMounted, setIsMounted] = useState(true);
  const [isExiting, setIsExiting] = useState(false);
  const mountedAtRef = useRef(performance.now());
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!ready) return;
    const remaining = Math.max(
      0,
      MINIMUM_DISPLAY_MS - (performance.now() - mountedAtRef.current)
    );
    const timer = window.setTimeout(() => setIsExiting(true), remaining);
    return () => window.clearTimeout(timer);
  }, [ready]);

  useEffect(() => {
    if (!isExiting) return;
    const reducedMotion = shouldReduceMotion();
    exitTimerRef.current = window.setTimeout(
      () => setIsMounted(false),
      reducedMotion ? 120 : getMotionDuration(EXIT_FALLBACK_MS)
    );
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [isExiting]);

  const handleTransitionEnd = (event: TransitionEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !isExiting) return;
    if (event.propertyName !== "opacity") return;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    setIsMounted(false);
  };

  if (!isMounted) return null;

  return (
    <div
      onTransitionEnd={handleTransitionEnd}
      className={`boot-splash fixed inset-0 z-50 flex items-center justify-center ${
        isExiting ? "boot-splash-exiting" : ""
      }`}
      aria-hidden={isExiting}
    >
      <div className="flex flex-col items-center">
        <img
          src={noesisLogo}
          alt="Noesis"
          className="h-32 w-32 rounded-2xl object-cover"
        />
        <div
          className="boot-splash-progress-track mt-7 rounded-full"
          role="progressbar"
          aria-label="Starting Noesis"
        >
          <div className="boot-splash-progress-indicator rounded-full" />
        </div>
        <p
          className="mt-3 font-mono text-[11px] tracking-wide text-[var(--text-muted)]"
          role="status"
          aria-live="polite"
        >
          {status ?? (ready ? "Ready" : "Checking local vault integrity…")}
        </p>
      </div>
    </div>
  );
}
