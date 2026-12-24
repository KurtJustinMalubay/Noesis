import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { closeTopPopup, getTopPopup } from "./popupLayerLogic";

const PopupTierContext = createContext<"popover" | "modal-popover">("popover");

export function usePopupTier() {
  return useContext(PopupTierContext);
}

export function PopupTierProvider({
  tier,
  children,
}: {
  tier: "popover" | "modal-popover";
  children: ReactNode;
}) {
  return <PopupTierContext.Provider value={tier}>{children}</PopupTierContext.Provider>;
}

export function getPopupRoot(): HTMLElement {
  let el = document.getElementById("popup-root");
  if (!el) {
    el = document.createElement("div");
    el.id = "popup-root";
    document.body.appendChild(el);
  }
  return el;
}

export function PopupRoot() {
  const [, setReady] = useState(false);

  useEffect(() => {
    getPopupRoot();
    setReady(true);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (
        document.querySelector(
          '[aria-modal="true"], [data-confirm-delete], [data-exit-confirmation]'
        )
      ) {
        return;
      }
      const top = getTopPopup();
      if (!top) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closeTopPopup();
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, []);

  return null;
}
