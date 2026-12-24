import assert from "node:assert/strict";
import {
  closeTopPopup,
  getPopupZIndex,
  getTopPopup,
  isTopPopup,
  markPopupOpened,
  registerPopup,
  resetPopupLayerForTests,
  unregisterPopup,
} from "../src/components/ui/popupLayerLogic.ts";

resetPopupLayerForTests();

const closed: string[] = [];
const a = registerPopup("popover", () => {
  closed.push("a");
  unregisterPopup(a);
});
const b = registerPopup("popover", () => {
  closed.push("b");
  unregisterPopup(b);
});

assert.equal(isTopPopup(b), true);
assert.equal(isTopPopup(a), false);
assert.ok(getPopupZIndex(b) > getPopupZIndex(a), "most recently opened popup should be on top");

markPopupOpened(a);
assert.equal(isTopPopup(a), true);
assert.ok(getPopupZIndex(a) > getPopupZIndex(b), "bringing a popup to front should raise it");

closeTopPopup();
assert.deepEqual(closed, ["a"]);
assert.equal(getTopPopup()?.id, b);

unregisterPopup(b);
assert.equal(getTopPopup(), null);

const modalEvents: string[] = [];
const modalPopover = registerPopup("modal-popover", () => {
  modalEvents.push("modal");
  unregisterPopup(modalPopover);
});
void modalEvents;
assert.ok(getPopupZIndex(modalPopover) >= 90, "modal-popover tier should use modal base z-index");
assert.ok(getPopupZIndex(modalPopover) < 100, "modal-popover tier must stay below confirm tier");
unregisterPopup(modalPopover);

resetPopupLayerForTests();
console.log("Popup layer logic OK");

