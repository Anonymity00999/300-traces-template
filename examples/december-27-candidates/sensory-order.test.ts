import { test } from "node:test";
import assert from "node:assert/strict";
import { timedRound, paperRound, type Priority } from "./sensory-order.ts";

const date = "2030-05-17";
const levels = new Map<string, Priority>([["rain", "A"], ["lamp", "B"], ["plain", "C"]]);
const editions = [...levels.keys()].map(id => ({
  id, approved: true, date, title: "Example " + id, href: "/daily-paper/" + date + "-" + id + "-aa00e1dd3300.html",
}));
const line = (id: string, time: string) => ({
  id, time, date, approved: true, sourceLabel: "Imaginary garden",
  author: "Sample", text: "Invented " + id, tag: "neutral",
});
const fragments = editions.map(x => line(x.id, "12:00"));
const ids = (items: { id: string }[]) => items.map(x => x.id);
test("a full round gives everyone a turn; first slots follow the 4/2/1 weights", () => {
  const counts = { rain: 0, lamp: 0, plain: 0 };
  for (let n = 0; n < 700; n++) {
    const draw = () => (n + .5) / 700;
    const papers = paperRound(editions, date, levels, draw);
    const ties = timedRound(fragments, date, 720, levels, draw);
    assert.deepEqual(ids(ties), ids(papers));
    assert.deepEqual(ids(papers).sort(), ["lamp", "plain", "rain"]);
    counts[papers[0].id as keyof typeof counts]++;
    const again = paperRound(editions, date, levels, draw, papers[2].id);
    assert.notEqual(again[0].id, papers[2].id);
    assert.equal(again.length, 3);
  }
  assert.deepEqual(counts, { rain: 400, lamp: 200, plain: 100 });
});
test("the inclusive two-hour interval and the source day outrank priority", () => {
  const pool = [
    line("early", "09:59"), line("first", "10:00"), ...fragments, line("last", "14:00"),
    line("late", "14:01"), { ...line("elsewhere", "13:00"), date: "2030-05-18" },
    { ...line("held", "12:00"), approved: false }, line("plain", "12:00"),
  ];
  const chosen = timedRound(pool, date, 720, levels, () => .99);
  assert.deepEqual(ids(chosen), ["first", "plain", "lamp", "rain", "last"]);
  assert.deepEqual(ids(timedRound([line("late", "23:59"), line("dawn", "00:00")], date, 0, levels, () => 0)), ["dawn"]);
  for (const bad of [-1, 1440, NaN, 3.2]) assert.deepEqual(timedRound(pool, date, bad, levels, () => 0), []);
});
test("exclude unavailable editions, duplicate IDs and paths; return display fields only", () => {
  const rows = [
    { ...editions[0], internalTestField: "omit" }, editions[0], { ...editions[0], id: "alias" },
    { ...editions[1], approved: false }, { ...editions[1], date: "2030-05-16" },
    { ...editions[2], href: "https://example.invalid/paper" },
  ];
  assert.deepEqual(paperRound(rows, date, levels, () => 0, "rain"), [editions[0]]);
  assert.deepEqual(paperRound([], date, levels, () => 0), []);
  assert.throws(() => paperRound(editions, date, levels, () => 1), RangeError);
  const plain = timedRound([{ ...line("new", "12:00"), internalTestField: "omit" }], date, 720, levels, () => 0);
  assert.equal(plain.length, 1);
  assert.equal(Object.hasOwn(plain[0], "internalTestField"), false);
});
