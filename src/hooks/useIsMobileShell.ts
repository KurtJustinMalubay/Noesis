import { useEffect, useState } from "react";
import { MOBILE_SHELL_MEDIA_QUERY } from "../utils/platform";

export function useIsMobileShell(): boolean {
  const [isMobile, setIsMobile] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.matchMedia(MOBILE_SHELL_MEDIA_QUERY).matches;
  });

  useEffect(() => {
    const media = window.matchMedia(MOBILE_SHELL_MEDIA_QUERY);
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return isMobile;
}
