import { useCallback, useEffect, useRef, useState } from "react";
import {
  getPopupZIndex,
  isTopPopup,
  markPopupOpened,
  registerPopup,
  subscribePopupLayer,
  unregisterPopup,
  updatePopupClose,
  type PopupTier,
} from "../shared/ui/popupLayerLogic";

export function usePopupLayer(
  open: boolean,
  close: () => void,
  tier: PopupTier = "popover",
) {
  const closeRef = useRef(close);
  closeRef.current = close;
  const idRef = useRef<number | null>(null);
  const [, setVersion] = useState(0);

  useEffect(() => subscribePopupLayer(() => setVersion((value) => value + 1)), []);

  useEffect(() => {
    if (!open) {
      if (idRef.current !== null) {
        unregisterPopup(idRef.current);
        idRef.current = null;
      }
      return;
    }
    const popupId = registerPopup(tier, () => closeRef.current());
    idRef.current = popupId;
    return () => {
      unregisterPopup(popupId);
      if (idRef.current === popupId) idRef.current = null;
    };
  }, [open, tier]);

  useEffect(() => {
    if (idRef.current !== null) updatePopupClose(idRef.current, () => closeRef.current());
  });

  const id = idRef.current;
  const bringToFront = useCallback(() => {
    if (idRef.current === null) return;
    markPopupOpened(idRef.current);
  }, []);

  return {
    zIndex: id === null ? 40 : getPopupZIndex(id),
    isTop: id === null ? false : isTopPopup(id),
    bringToFront,
    popupId: id,
  };
}
