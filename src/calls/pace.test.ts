import assert from "node:assert/strict";
import { test } from "node:test";
import { paceAfter } from "./pace.ts";

const after = (start: number, ...said: string[]) =>
  paceAfter(
    start,
    said.map((content) => ({ role: "user", content })),
  );

test("천천히 말해 달라고 할 때마다 느려지고, 끝없이 느려지지는 않아요", () => {
  for (const said of [
    "Can you slow down?",
    "Please speak slowly.",
    "You're too fast.",
    "천천히 말해 줘",
    "말이 너무 빨라",
  ]) {
    assert.equal(after(100, said), 90, said);
  }
  assert.equal(after(75, "Slow down.", "Yeah.", "Slower... speak slower."), 60);
});

test("더 빨리 말해 달라고 하면 다시 빨라져요", () => {
  assert.equal(after(75, "You can talk faster."), 85);
});

test("다른 이야기에 나온 느리다는 말은 넘어가요", () => {
  for (const said of ["The bus was so slow.", "I had a slow day.", "He ran fast."]) {
    assert.equal(after(100, said), 100, said);
  }
  assert.equal(paceAfter(100, [{ role: "assistant", content: "Slow down!" }]), 100);
});
