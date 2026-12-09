import assert from "node:assert/strict";
import { getComposerKeyboardInset } from "../src/utils/keyboardInset.ts";

const currentComposerBottom = 904;
const currentInset = 648;
const keyboardTop = 1_080;

const nextInset = getComposerKeyboardInset(
  currentComposerBottom,
  currentInset,
  0,
  keyboardTop
);

assert.equal(nextInset, 472);
assert.equal(
  currentComposerBottom + currentInset - nextInset,
  keyboardTop,
  "the composer should align to the keyboard rather than leave a blank gap"
);
assert.equal(
  getComposerKeyboardInset(500, 0, 0, 700),
  0,
  "the composer must not move when the keyboard is below it"
);
assert.equal(
  getComposerKeyboardInset(432, 0, 0, 432),
  0,
  "a resized app viewport already keeps the composer above a docked keyboard"
);
assert.equal(
  getComposerKeyboardInset(904, 0, 0, 1_080),
  0,
  "a floating keyboard must not move the composer when the viewport is unchanged"
);

console.log("Mobile keyboard inset checks passed.");
