import assert from "node:assert/strict";
import { test } from "node:test";
import { BYTES_PER_MS, type Voice } from "./parts.ts";
import { paced } from "./stretch.ts";

const SECOND = 1000 * BYTES_PER_MS;
/** 200Hz로 1초 동안 울리는 소리예요. 크기는 하나뿐이고 부호만 바뀌어요. */
const tone = Uint8Array.from({ length: SECOND }, (_, i) => (i % 40 < 20 ? 0xa0 : 0x20));

async function speak(percent: number, pieceSize: number) {
  const voice: Voice = {
    async *speak() {
      for (let at = 0; at < tone.length; at += pieceSize) {
        const isLast = at + pieceSize >= tone.length;
        const words = isLast ? [{ text: "Hey.", endsAtMs: 900 }] : [];
        yield { audio: tone.subarray(at, at + pieceSize), words };
      }
    },
  };
  const audio: number[] = [];
  const words = [];
  const nothing = (async function* () {})();
  const { signal } = new AbortController();
  for await (const spoken of paced(voice, () => percent).speak(nothing, signal)) {
    audio.push(...spoken.audio);
    words.push(...spoken.words);
  }
  return { audio, words };
}

const pitchOf = (audio: number[]) => {
  const rises = audio.filter((byte, i) => i > 0 && byte & 0x80 && !((audio[i - 1] ?? 0) & 0x80));
  return rises.length / (audio.length / SECOND);
};

test("느리게 말하면 높낮이는 그대로고 길이만 늘어나요", async () => {
  for (const percent of [60, 75, 120]) {
    const { audio, words } = await speak(percent, 1000);
    assert.equal(audio.length, Math.round(SECOND / (percent / 100)));
    assert.ok(Math.abs(pitchOf(audio) - 200) < 6, `${percent}: ${pitchOf(audio)}Hz`);
    assert.equal(words[0]?.endsAtMs, 900 / (percent / 100));
  }
});

test("소리가 어떻게 나뉘어 와도 결과가 같고, 원래 빠르기면 손대지 않아요", async () => {
  assert.deepEqual((await speak(75, 77)).audio, (await speak(75, SECOND)).audio);
  assert.deepEqual((await speak(100, 1000)).audio, [...tone]);
});
