import assert from "node:assert/strict";
import { test } from "node:test";
import { type Clue, follow, levelOf } from "./level.ts";
import { measure } from "./speech.ts";

const day = (number: number) => new Date(Date.UTC(2026, 0, number));
const call = (value: number, on: number, words = 200): Clue => ({
  from: "call",
  value,
  words,
  at: day(on),
});
const last = (clues: Clue[]) => {
  const level = follow(clues).at(-1);
  assert.ok(level);
  return level;
};

test("더듬고 되풀이한 말을 받아 적었어도 지웠어도 똑같이 센다", () => {
  const verbatim = measure([
    "Uh, I I went to, um, I went to the ho- hospital because, er, I was sick.",
  ]);
  const tidied = measure(["I went to, I went to the hospital because I was sick."]);
  assert.deepEqual(verbatim, tidied);
  assert.equal(verbatim?.words, 9);
});

test("한국어로만 말했으면 영어를 재지 않는다", () => {
  assert.equal(measure(["그게 뭐였더라", "아 맞다!"]), undefined);
});

test("길게 이어서 다양하게 말할수록 높게 짐작한다", () => {
  const short = measure(Array(20).fill("Yes, I like it. It is good."));
  const long = measure([
    `Well, when I was in college I worked at a small bakery, and the owner would always tell us
     strange stories while we cleaned up, so I ended up staying late even though I was exhausted.`,
    `I thought about quitting because the pay was terrible, but then my roommate said she might
     join me, which made the whole thing much more fun than I had expected.`,
  ]);
  assert.ok(short && long);
  assert.ok(levelOf(long) > levelOf(short) + 1);
});

test("통화 한 번으로 크게 바뀌지 않고, 쌓일수록 통화 쪽으로 간다", () => {
  const [once, , , , many] = follow([1, 2, 3, 4, 5].map((on) => call(4, on)));
  assert.ok(once && many);
  assert.ok(once.value < 3.6);
  assert.ok(many.value > once.value);
  assert.ok(many.give < once.give);
});

test("적게 말한 통화는 덜 믿는다", () => {
  assert.ok(last([call(4, 1, 400)]).value > last([call(4, 1, 100)]).value);
});

test("시험 등급을 알면 말버릇이 만드는 치우침을 걷어 내고, 그 뒤의 변화만 따라간다", () => {
  const known: Clue = { from: "test", value: 2, at: day(1) };
  const chatty = [2, 3, 4, 5, 6, 7].map((on) => call(3, on));
  const steady = last([known, ...chatty]).value;
  assert.ok(steady < 2.4, "통화는 늘 3으로 나와도 시험은 2였어요");
  const later = [40, 42, 44, 46, 48, 50].map((on) => call(3.8, on));
  assert.ok(last([known, ...chatty, ...later]).value > steady + 0.1);
});
