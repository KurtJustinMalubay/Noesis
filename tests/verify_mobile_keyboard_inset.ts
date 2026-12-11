import assert from "node:assert/strict";
import {
  getComposerKeyboardInset,
  getKeyboardViewportOverlap,
} from "../src/utils/keyboardInset.ts";

const currentComposerBottom = 904;
const currentInset = 648;
const keyboardTop = 1_080;

assert.equal(
  getKeyboardViewportOverlap(0, 1_080, 1_700),
  620,
  "docked keyboard overlap should follow its current resized height"
);
assert.equal(
  getKeyboardViewportOverlap(0, 1_440, 1_700),
  260,
  "a different keyboard height should be measured dynamically"
);
assert.equal(
  getKeyboardViewportOverlap(0, 1_700, 1_700),
  0,
  "a floating keyboard that does not resize the viewport should not create an inset"
);

const nextInset = getComposerKeyboardInset(
  currentComposerBottom,
  currentInset,
  0,
  keyboardTop,
  1_700
);

assert.equal(nextInset, 472);
assert.equal(
  currentComposerBottom + currentInset - nextInset,
  keyboardTop,
  "the composer should align to the keyboard rather than leave a blank gap"
);
assert.equal(
  getComposerKeyboardInset(500, 0, 0, 700, 700),
  0,
  "the composer must not move when the keyboard is below it"
);
assert.equal(
  getComposerKeyboardInset(432, 0, 0, 432, 432),
  0,
  "a resized app viewport already keeps the composer above a docked keyboard"
);
assert.equal(
  getComposerKeyboardInset(904, 0, 0, 1_080, 1_080),
  0,
  "a floating keyboard must not move the composer when the viewport is unchanged"
);
assert.equal(
  getComposerKeyboardInset(1_552, 0, 0, 1_080, 1_440),
  360,
  "manual movement must not exceed the keyboard overlap when the app viewport also resized"
);

console.log("Mobile keyboard inset checks passed.");
