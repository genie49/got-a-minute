import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, type ServerHttp2Session, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { createBrain } from "./brain.ts";

type Reply = (stream: ServerHttp2Stream) => void;

/** 글을 조각조각 보내고 마쳐요. */
const says =
  (...pieces: string[]): Reply =>
  (stream) => {
    for (const content of pieces) {
      stream.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
    }
    stream.end("data: [DONE]\n\n");
  };
const fails: Reply = (stream) => {
  stream.respond({ ":status": 503 });
  stream.end('{"error":{"message":"busy"}}');
};
const staysQuiet: Reply = () => {};

/** 이 순서대로 답하는 가짜 OpenRouter를 켜요. */
async function start(t: TestContext, ...replies: Reply[]) {
  const asked: { models: string[]; provider: object }[] = [];
  const streams: ServerHttp2Stream[] = [];
  const sessions: ServerHttp2Session[] = [];
  const server = createServer();
  server.on("session", (session) => sessions.push(session));
  server.on("stream", async (stream) => {
    stream.on("error", () => {});
    streams.push(stream);
    asked.push((await json(stream)) as (typeof asked)[number]);
    replies.shift()?.(stream);
  });
  await once(server.listen(0), "listening");
  const { port } = server.address() as AddressInfo;
  const brain = createBrain({ apiKey: "example", url: `http://localhost:${port}` });
  t.after(() => {
    brain.close();
    server.close();
  });
  const answer = async (signal = new AbortController().signal) => {
    const pieces: string[] = [];
    for await (const piece of brain.answer([{ role: "user", content: "Hello?" }], signal)) {
      pieces.push(piece);
    }
    return pieces;
  };
  return { asked, streams, sessions, answer };
}

const NEMOTRON = "nvidia/nemotron-3-ultra-550b-a55b";
const GLM = "z-ai/glm-5.2";

test("정해 둔 서버에만, 저장하지 않는 조건으로 물어보고 쓰는 대로 받아요", async (t) => {
  const { asked, answer } = await start(t, says("Hey", " there!"));
  assert.deepEqual(await answer(), ["Hey", " there!"]);
  const hosts = ["kt/nvfp4", "baseten/us/fast", "coreweave/fp4"];
  assert.deepEqual(asked[0]?.models, [NEMOTRON, GLM]);
  assert.deepEqual(asked[0]?.provider, {
    order: hosts,
    only: hosts,
    data_collection: "deny",
    zdr: true,
  });
});

test("첫마디가 늦으면 예비에도 묻고, 먼저 온 답을 써요", async (t) => {
  const { asked, streams, answer } = await start(t, staysQuiet, says("Hey!"));
  assert.deepEqual(await answer(), ["Hey!"]);
  assert.deepEqual(asked[1]?.models, [GLM]);
  if (!streams[0]?.closed) await once(streams[0] as ServerHttp2Stream, "close");
});

test("실패하면 더 기다리지 않고 예비에 물어요", async (t) => {
  const { answer } = await start(t, fails, says("Hey!"));
  const began = performance.now();
  assert.deepEqual(await answer(), ["Hey!"]);
  assert.ok(performance.now() - began < 500);
});

test("답이 비었거나 둘 다 실패하면 오류를 내요", async (t) => {
  const { answer } = await start(t, says(), fails);
  await assert.rejects(answer());
});

test("말을 그만두면 쓰던 답도 멈추게 해요", async (t) => {
  const { streams, answer } = await start(t, staysQuiet);
  const stop = new AbortController();
  const answering = answer(stop.signal);
  while (!streams[0]) await new Promise((resolve) => setTimeout(resolve, 5));
  stop.abort();
  await assert.rejects(answering);
  if (!streams[0].closed) await once(streams[0], "close");
});

test("연결이 끊긴 뒤에도 다음 답은 다시 연결해서 받아요", async (t) => {
  const { sessions, answer } = await start(t, says("Hey!"), says("Still there?"));
  await answer();
  assert.equal(sessions.length, 1);
  sessions[0]?.destroy();
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.deepEqual(await answer(), ["Still there?"]);
});
