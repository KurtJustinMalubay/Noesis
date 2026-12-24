export type PopupTier = "popover" | "modal-popover";

export const POPUP_TIER_BASE: Record<PopupTier, number> = {
  popover: 40,
  "modal-popover": 90,
};

export const POPUP_TIER_CAP: Record<PopupTier, number> = {
  // Must stay below the next tier (drawer 60 for popovers, confirm 100 for modal-popover).
  popover: 59,
  "modal-popover": 99,
};

export interface PopupRegistration {
  id: number;
  tier: PopupTier;
  order: number;
  close: () => void;
}

type Listener = () => void;

let nextId = 1;
let nextOrder = 1;
const stack: PopupRegistration[] = [];
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribePopupLayer(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetPopupLayerForTests(): void {
  stack.length = 0;
  nextId = 1;
  nextOrder = 1;
  emit();
}

export function registerPopup(tier: PopupTier, close: () => void): number {
  const id = nextId++;
  stack.push({ id, tier, order: nextOrder++, close });
  emit();
  return id;
}

export function updatePopupClose(id: number, close: () => void): void {
  const entry = stack.find((item) => item.id === id);
  if (entry) entry.close = close;
}

export function unregisterPopup(id: number): void {
  const index = stack.findIndex((entry) => entry.id === id);
  if (index >= 0) {
    stack.splice(index, 1);
    emit();
  }
}

export function markPopupOpened(id: number): void {
  const entry = stack.find((item) => item.id === id);
  if (!entry) return;
  entry.order = nextOrder++;
  emit();
}

export function getPopupZIndex(id: number): number {
  const entry = stack.find((item) => item.id === id);
  if (!entry) return POPUP_TIER_BASE.popover;
  const tierEntries = stack
    .filter((item) => item.tier === entry.tier)
    .sort((a, b) => a.order - b.order);
  const rank = tierEntries.findIndex((item) => item.id === id);
  return Math.min(POPUP_TIER_CAP[entry.tier], POPUP_TIER_BASE[entry.tier] + Math.max(0, rank));
}

export function isTopPopup(id: number): boolean {
  if (stack.length === 0) return false;
  const top = [...stack].sort((a, b) => a.order - b.order)[stack.length - 1];
  return top?.id === id;
}

export function getTopPopup(): PopupRegistration | null {
  if (stack.length === 0) return null;
  return [...stack].sort((a, b) => a.order - b.order)[stack.length - 1] ?? null;
}

export function closeTopPopup(): boolean {
  const top = getTopPopup();
  if (!top) return false;
  top.close();
  return true;
}

export function getPopupSnapshot(): PopupRegistration[] {
  return stack.map((entry) => ({ ...entry }));
}
