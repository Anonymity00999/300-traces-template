import test from "node:test";
import assert from "node:assert/strict";
import {
  instructionActivities, PINNED_ID, readLibrary, saveInstruction, STORAGE_KEY,
} from "../app/instruction-records.ts";

const pass = "example-scoped-pass-one", other = "example-scoped-pass-two";
const card = { id: "note", instruction: "A private idea", createdAt: "2026-04-16T07:21:45.000Z" };
const fixed = { ...card, id: PINNED_ID, instruction: "Public invitation", fixed: true };
function fixture(cards = []) {
  const values = new Map([[STORAGE_KEY, JSON.stringify(cards)]]);
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test("a browser's old library is readable, never assigned by viewing or exporting", () => {
  const store = fixture([{ ...card, personalEmail: "omit", instructionEn: "do not export" }]);
  store.setItem(STORAGE_KEY + ":progress:" + PINNED_ID, "done");
  const shown = readLibrary(pass, fixed, store);
  assert.equal(shown[0].step, "done");
  assert.equal(shown[1].instruction, card.instruction);
  assert.deepEqual(instructionActivities(pass, "zh", store), []);
  assert.deepEqual(instructionActivities(other, "en", store), []);
  assert.ok(saveInstruction(pass, { ...shown[1], step: "started" }, "update", store));
  assert.deepEqual(instructionActivities(pass, "zh", store), [
    { kind:"instruction", id:"instruction-note", title:card.instruction, status:"started", at:card.createdAt },
  ]);
  assert.deepEqual(instructionActivities(other, "zh", store), []);
  assert.equal(readLibrary(other, fixed, store).length, 1);
});

test("scoped instructions and invitation progress survive edits in another pass, without exporting deleted text", () => {
  const store = fixture();
  assert.ok(saveInstruction(pass, card, "add", store));
  assert.ok(saveInstruction(pass, { ...fixed, step: "started" }, "update", store));
  assert.ok(saveInstruction(other, { ...fixed, step: "done" }, "update", store));
  assert.ok(saveInstruction(other, { ...card, id: "another", instruction: "Other note" }, "add", store));
  assert.equal(saveInstruction(other, card, "remove", store), false);
  const mine = instructionActivities(pass, "zh", store);
  assert.equal(mine.length, 2);
  assert.equal(mine[0].status, "started");
  assert.match(mine[0].title, /知乎活动帖的评论区/);
  assert.ok(!Object.hasOwn(mine[0], "at"));
  assert.equal(mine[1].title, card.instruction);
  assert.doesNotMatch(JSON.stringify(mine), /Other note|example-scoped-pass|personalEmail/);
  assert.ok(saveInstruction(pass, card, "remove", store));
  assert.deepEqual(instructionActivities(pass, "zh", store), [mine[0]]);
  const theirs = instructionActivities(other, "en", store);
  assert.equal(theirs[0].status, "done");
  assert.match(theirs[0].title, /sooon village/);
  assert.equal(theirs[1].title, "Other note");
});

test("missing pass, inaccessible storage and damaged arrays do not expose or overwrite data", () => {
  const store = fixture([card]);
  assert.deepEqual(instructionActivities("", "en", store), []);
  assert.equal(saveInstruction("", card, "update", store), false);
  store.setItem(STORAGE_KEY, "broken");
  assert.equal(saveInstruction(pass, card, "add", store), false);
  assert.equal(store.getItem(STORAGE_KEY), "broken");
  assert.deepEqual(instructionActivities(pass, "en", store), []);
  const unavailable = {getItem: () => { throw new Error("disabled"); }};
  assert.deepEqual(instructionActivities(pass, "en", unavailable), []);
  assert.equal(saveInstruction(pass, card, "add", unavailable), false);
});
