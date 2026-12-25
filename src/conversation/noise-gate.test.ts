import assert from "node:assert/strict";
import { test } from "node:test";
import { NoiseGate } from "./noise-gate.ts";

const FAINT = 0xfa;
const VOICE = 0x60;
const SILENT = 0xff;

/** 20ms짜리 소리를 차례로 들려주고, 받아쓰기에 간 소리를 같은 길이로 나눠 돌려줘요. */
function passThrough(sounds: number[]): (number | undefined)[] {
  const gate = new NoiseGate();
  return sounds.flatMap((sound) =>
    gate.pass(new Uint8Array(160).fill(sound)).map(([byte]) => byte),
  );
}
const times = (count: number, sound: number) => Array<number>(count).fill(sound);

test("말소리에 붙은 작은 소리는 그대로 들려주고, 멀리 떨어진 것은 조용하게 바꿔요", () => {
  const passed = passThrough([...times(30, FAINT), ...times(5, VOICE), ...times(60, FAINT)]);
  assert.deepEqual(passed, [
    ...times(20, SILENT),
    ...times(10, FAINT),
    ...times(5, VOICE),
    ...times(29, FAINT),
    ...times(21, SILENT),
  ]);
});
