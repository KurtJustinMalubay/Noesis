import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  getMotionDuration,
  shouldReduceMotion,
} from "../../utils/motionProfile";

const DEFAULT_EXIT_DURATION = 160;

export function useDelayedUnmount(
  present: boolean,
  exitDuration = DEFAULT_EXIT_DURATION
): { mounted: boolean; visible: boolean } {
  const [mounted, setMounted] = useState(present);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let frame = 0;
    let enterFallback = 0;
    let timeout = 0;

    if (present) {
      setMounted(true);
      if (typeof window.requestAnimationFrame === "function") {
        frame = window.requestAnimationFrame(() => setVisible(true));
      } else {
        setVisible(true);
      }
      enterFallback = window.setTimeout(() => setVisible(true), 100);
    } else {
      setVisible(false);
      if (mounted) {
        if (shouldReduceMotion()) {
          setMounted(false);
        } else {
          timeout = window.setTimeout(
            () => setMounted(false),
            getMotionDuration(exitDuration)
          );
        }
      }
    }

    return () => {
      if (frame) cancelAnimationFrame(frame);
      if (enterFallback) window.clearTimeout(enterFallback);
      if (timeout) window.clearTimeout(timeout);
    };
  }, [present, exitDuration, mounted]);

  return { mounted, visible };
}

interface AnimatedPresenceProps {
  present: boolean;
  motion: "modal" | "side-panel" | "toast" | "popover";
  className?: string;
  style?: CSSProperties;
  exitDuration?: number;
  onBackdropClick?: () => void;
  children: ReactNode;
}

export function AnimatedPresence({
  present,
  motion,
  className,
  style,
  exitDuration,
  onBackdropClick,
  children,
}: AnimatedPresenceProps) {
  const defaultExitDuration =
    motion === "side-panel" ? 220 : DEFAULT_EXIT_DURATION;
  const { mounted, visible } = useDelayedUnmount(
    present,
    exitDuration ?? defaultExitDuration
  );
  const retainedChildren = useRef(children);

  useEffect(() => {
    if (present) retainedChildren.current = children;
  }, [children, present]);

  if (!mounted) return null;

  return (
    <div
      className={`motion-presence ${className ?? ""}`}
      style={style}
      data-motion={motion}
      data-presence={visible ? "visible" : "hidden"}
      aria-hidden={!present}
      inert={!present}
      onClick={
        onBackdropClick
          ? (event) => {
              if (event.target === event.currentTarget) {
                onBackdropClick();
              }
            }
          : undefined
      }
    >
      {present ? children : retainedChildren.current}
    </div>
  );
}


