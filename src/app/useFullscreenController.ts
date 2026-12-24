import { useCallback, useEffect, useRef, useState } from "react";
import {
  setNativeFullscreen,
  toggleNativeFullscreen,
} from "../utils/windowControls";

export type UseFullscreenControllerArgs = {
  dbReady: boolean;
  launchInFullscreen: boolean;
  showToast: (message: string | null) => void;
};

export type UseFullscreenControllerResult = {
  isFullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
};

export function useFullscreenController({
  dbReady,
  launchInFullscreen,
  showToast,
}: UseFullscreenControllerArgs): UseFullscreenControllerResult {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const launchFullscreenApplied = useRef(false);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    if (!dbReady || launchFullscreenApplied.current) return;
    launchFullscreenApplied.current = true;
    if (!launchInFullscreen) return;
    void setNativeFullscreen(true)
      .then(setIsFullscreen)
      .catch((error) =>
        showToastRef.current(
          error instanceof Error ? error.message : String(error)
        )
      );
  }, [dbReady, launchInFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    try {
      const next = await toggleNativeFullscreen();
      setIsFullscreen(next);
    } catch (error) {
      showToastRef.current(error instanceof Error ? error.message : String(error));
    }
  }, []);

  return { isFullscreen, toggleFullscreen };
}
