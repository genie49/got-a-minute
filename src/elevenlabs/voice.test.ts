import assert from "node:assert/strict";
import { mock, type TestContext, test } from "node:test";
import { BYTES_PER_MS, type Spoken } from "../conversation/parts.ts";
import { type PretendSocket, pretendSockets } from "./pretend-socket.ts";
import { createVoice } from "./voice.ts";

const settled = () => new Promise((resolve) => setImmediate(resolve));

async function* write(sentences: string[]): AsyncIterable<string> {
  yield* sentences;
}

function start(t: TestContext) {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const sockets = pretendSockets(t);
  const voice = createVoice({ apiKey: "example", voiceId: "friend" });
  t.after(() => {
    voice.close();
    mock.timers.reset();
  });
  /** 답 하나를 읽어요. 읽은 소리는 spoken에 쌓이고, 끝나거나 실패하면 done이 끝나요. */
  const say = (...sentences: string[]) => {
    const spoken: Spoken[] = [];
    const stop = new AbortController();
    const done = (async () => {
      for await (const part of voice.speak(write(sentences), stop.signal)) spoken.push(part);
    })();
    done.catch(() => {});
    return { spoken, done, stop: () => stop.abort() };
  };
  return { sockets, say };
}

/** 서버가 보내는 소리 한 조각이에요. 글자마다 100ms씩 걸려요. */
function piece(text: string, isLast = false): object {
  const chars = [...text];
  return {
    audio: Buffer.alloc(chars.length * 100 * BYTES_PER_MS).toString("base64"),
    alignment: {
      chars,
      char_start_times_ms: chars.map((_, i) => i * 100),
      char_durations_ms: chars.map(() => 100),
    },
    is_final: isLast,
  };
}

const textsTo = (socket: PretendSocket | undefined) =>
  socket?.sent.flatMap((message) => {
    const [input] = (message.inputs ?? []) as { text: string }[];
    return input ? [message.flush ? `${input.text}(flush)` : input.text] : [];
  });

test("미리 열어 둔 연결로, 첫 문장은 더 기다리지 않고 바로 읽게 해요", async (t) => {
  const { sockets, say } = start(t);
  for (const socket of sockets) socket.accept();
  assert.equal(sockets.length, 2);
  say("Hey! ", "Got a minute?");
  await settled();
  assert.deepEqual(sockets[0]?.sent[0], { voices: ["friend"] });
  assert.deepEqual(textsTo(sockets[0]), ["Hey! (flush)", "Got a minute?"]);
  assert.deepEqual(sockets[0]?.sent.at(-1), { close_socket: true });
  // 다음 답이 쓸 연결을 하나 더 열어 둬요.
  assert.equal(sockets.length, 3);
});

test("조각에 걸쳐 온 글자를 낱말로 모으고, 답의 처음부터 잰 시간을 붙여요", async (t) => {
  const { sockets, say } = start(t);
  sockets[0]?.accept();
  const { spoken, done } = say("Hey! Got it.");
  await settled();
  sockets[0]?.gets(piece("Hey! G"));
  sockets[0]?.gets(piece("ot it.", true));
  await done;
  assert.deepEqual(
    spoken.map(({ words }) => words),
    [
      [{ text: "Hey!", endsAtMs: 400 }],
      [
        { text: "Got", endsAtMs: 800 },
        { text: "it.", endsAtMs: 1200 },
      ],
    ],
  );
});

test("말을 그만두면 연결을 닫아서 더 읽지 않게 해요", async (t) => {
  const { sockets, say } = start(t);
  sockets[0]?.accept();
  const { spoken, stop } = say("So I was at the bus stop.");
  await settled();
  sockets[0]?.gets(piece("So I "));
  await settled();
  stop();
  await settled();
  assert.equal(sockets[0]?.readyState, 3);
  assert.equal(spoken.length, 1);
});

test("읽다가 막히거나 소리가 오지 않으면 실패로 끝나요", async (t) => {
  const { sockets, say } = start(t);
  for (const socket of sockets) socket.accept();
  const refused = say("Hey!");
  const silent = say("Hey!");
  await settled();
  sockets[2]?.accept();
  const stalled = say("So I was at the bus stop.");
  await settled();
  sockets[0]?.gets({ error: "quota_exceeded", message: "no credits left" });
  sockets[2]?.gets(piece("So I "));
  mock.timers.tick(20_000);
  await assert.rejects(refused.done, /no credits left/);
  await assert.rejects(silent.done, /소리가 오지 않아요/);
  await assert.rejects(stalled.done, /소리가 오지 않아요/);
});

test("미리 열어 둔 연결이 끊겼으면 새로 열어서 써요", async (t) => {
  const { sockets, say } = start(t);
  sockets[0]?.refuse();
  sockets[1]?.accept();
  await settled();
  mock.timers.tick(10_000);
  await settled();
  assert.deepEqual(sockets[1]?.sent.at(-1), { keep_alive: true });
  assert.equal(sockets.length, 3);
  sockets[1]?.close();
  sockets[2]?.accept();
  say("Hey!");
  await settled();
  assert.deepEqual(textsTo(sockets[2]), ["Hey!(flush)"]);
});
