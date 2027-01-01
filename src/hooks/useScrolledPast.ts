import { useCallback, useEffect, useState, type UIEvent } from "react";

export const PATH_TOP_FADE_MASK =
  "linear-gradient(to bottom, transparent 0px, rgba(0, 0, 0, 0.25) 24px, rgba(0, 0, 0, 0.8) 48px, black 64px)";

export function useScrolledPast(threshold = 8, resetKey?: string | null) {
  const [isScrolledPast, setIsScrolledPast] = useState(false);

  useEffect(() => {
    setIsScrolledPast(false);
  }, [resetKey]);

  const onScroll = useCallback(
    (event: UIEvent<HTMLElement>) => {
      const next = event.currentTarget.scrollTop > threshold;
      setIsScrolledPast((prev) => (prev === next ? prev : next));
    },
    [threshold]
  );

  return { isScrolledPast, onScroll };
}
