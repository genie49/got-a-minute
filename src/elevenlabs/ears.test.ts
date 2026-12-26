import assert from "node:assert/strict";
import { mock, type TestContext, test } from "node:test";
import { BYTES_PER_MS, type Heard } from "../conversation/parts.ts";
import { createEars } from "./ears.ts";
import { type PretendSocket, pretendSockets } from "./pretend-socket.ts";

const sound = (ms: number) => new Uint8Array(ms * BYTES_PER_MS).fill(0x20);

/** 보낸 소리의 길이를 차례로 적어요. 확정해 달라고 한 것에는 표시를 붙여요. */
const sentTo = (socket: PretendSocket | undefined) =>
  socket?.sent.map(({ audio_base_64, commit }) => {
    const ms = Buffer.from(String(audio_base_64), "base64").length / BYTES_PER_MS;
    return commit ? `${ms}ms, commit` : `${ms}ms`;
  });

function listen(t: TestContext) {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const sockets = pretendSockets(t);
  const heard: Heard[] = [];
  const lost: string[] = [];
  const listening = createEars({ apiKey: "example" }).listen(
    (words) => heard.push(words),
    (error) => lost.push(error.message),
  );
  t.after(() => {
    listening.close();
    mock.timers.reset();
  });
  const start = (socket: PretendSocket | undefined) => {
    socket?.accept();
    socket?.gets({ message_type: "session_started" });
  };
  const gets = (text: string) => sockets.at(-1)?.gets({ message_type: "partial_transcript", text });
  return { sockets, listening, heard, lost, start, gets };
}

test("연결되기 전에 한 말도 빠뜨리지 않고 보내요", (t) => {
  const { sockets, listening, start } = listen(t);
  listening.hear(sound(20));
  listening.hear(sound(40));
  start(sockets[0]);
  listening.hear(sound(20));
  listening.hear(sound(20));
  assert.deepEqual(sentTo(sockets[0]), ["2400ms", "60ms", "40ms"]);
});

test("마침표로 끝난 글만 문장을 끝맺은 것으로 전해요", (t) => {
  const { sockets, heard, start, gets } = listen(t);
  start(sockets[0]);
  const finished = ["I think so.", 'How do you say "이직"?', 'He said, "Bye!"'];
  const unfinished = ["I went to the", "I think-", "The movie was...", "My friend, uh,"];
  for (const text of [...finished, ...unfinished]) gets(text);
  assert.deepEqual(
    heard.filter((words) => words.finished).map((words) => words.text),
    finished,
  );
});

test("확정해 달라고 하면 남은 소리까지 보내고, 확정된 글을 전해요", (t) => {
  const { sockets, listening, heard, start } = listen(t);
  start(sockets[0]);
  listening.hear(sound(20));
  listening.settle();
  assert.equal(sentTo(sockets[0])?.at(-1), "20ms, commit");
  sockets[0]?.gets({ message_type: "committed_transcript", text: "Hello?" });
  assert.deepEqual(heard, [{ text: "Hello?", finished: true, settled: true }]);
});

test("전화를 기다리느라 보낼 소리가 없어도 연결을 살려 둬요", (t) => {
  const { sockets, start } = listen(t);
  start(sockets[0]);
  mock.timers.tick(15_000);
  assert.deepEqual(sentTo(sockets[0]), ["2400ms", "100ms", "100ms"]);
});

test("연결이 끊기면 받아쓰던 말을 마무리하고, 그동안 한 말부터 다시 보내요", (t) => {
  const { sockets, listening, heard, start, gets } = listen(t);
  start(sockets[0]);
  gets("I went to the");
  sockets[0]?.close();
  assert.deepEqual(heard.at(-1), { text: "", finished: false, settled: true });
  listening.hear(sound(60));
  listening.settle();
  mock.timers.tick(200);
  start(sockets[1]);
  assert.deepEqual(sentTo(sockets[1]), ["2400ms", "60ms"]);
});

test("다시 연결하다 거절당해도 포기하지 않고 이어서 들어요", (t) => {
  const { sockets, listening, start } = listen(t);
  start(sockets[0]);
  sockets[0]?.close();
  mock.timers.tick(200);
  sockets[1]?.refuse();
  listening.hear(sound(60));
  mock.timers.tick(200);
  start(sockets[2]);
  assert.deepEqual(sentTo(sockets[2]), ["2400ms", "60ms"]);
});

test("거듭 끊기면 이유를 알리고 그만둬요", (t) => {
  const { sockets, lost } = listen(t);
  for (let i = 0; i < 10; i += 1) {
    sockets.at(-1)?.gets({ message_type: "quota_exceeded", error: "no credits left" });
    sockets.at(-1)?.close();
    mock.timers.tick(200);
  }
  assert.equal(sockets.length, 6);
  assert.equal(lost.length, 1);
  assert.match(lost[0] ?? "", /no credits left/);
});
