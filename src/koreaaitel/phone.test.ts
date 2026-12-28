import assert from "node:assert/strict";
import { mock, type TestContext, test } from "node:test";
import { setTimeout as later, setImmediate as soon } from "node:timers/promises";
import type { Ringing } from "../calls/phone.ts";
import { createPhones } from "./phone.ts";

const MINHO = "+821012345678";
const UNRECORDED = { isRecorded: false };

/** 사업자 서버인 척하는 연결이에요. */
class Socket {
  static readonly OPEN = 1;
  readonly url: string;
  readonly sent: Record<string, unknown>[] = [];
  readyState = 0;
  onopen = () => {};
  onerror = () => {};
  onclose = (_: { code: number }) => {};
  onmessage = (_: { data: string }) => {};

  constructor(url: string) {
    this.url = url;
  }

  send(message: string): void {
    this.sent.push(JSON.parse(message));
  }

  /** Node는 아직 열고 있는 연결을 닫으면 close는 알리지 않고, 닫는 도중에 error를 알려요. */
  close(code = 1000): void {
    if (this.readyState === 3) return;
    const wasOpen = this.readyState === 1;
    if (!wasOpen) this.onerror();
    this.readyState = 3;
    if (wasOpen) this.onclose({ code });
  }

  accept(): void {
    this.readyState = 1;
    this.onopen();
  }

  /** Node는 한 번도 열리지 못한 연결에 close 없이 error만 알려요. */
  refuse(): void {
    this.onerror();
  }

  gets(message: object): void {
    this.onmessage({ data: JSON.stringify(message) });
  }
}

const CA1 = "http://kat.example/v1/accounts/AC1/calls/CA1";
const isCancelling = (body: unknown) => (body as { Status?: string }).Status === "completed";

function turnOn(t: TestContext) {
  const sockets: Socket[] = [];
  const requests: { url: string; body: unknown }[] = [];
  const real = globalThis.WebSocket;
  globalThis.WebSocket = class extends Socket {
    constructor(url: string) {
      super(url);
      sockets.push(this);
    }
  } as unknown as typeof WebSocket;
  /** 끊어 달라는 부탁에 차례로 이 답을 줘요. 다 쓰면 들어줘요. */
  const cancelAnswers: Promise<Response>[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, { body }: { body: string }) => {
    const asked = JSON.parse(body);
    requests.push({ url, body: asked });
    const answer = isCancelling(asked) ? cancelAnswers.shift() : undefined;
    return answer ?? Response.json({ callId: "CA1" }, { status: 201 });
  });
  const rings: Ringing[] = [];
  const phone = createPhones({ apiKey: "example", accountId: "AC1", url: "http://kat.example" })(
    "+821000000001",
    (ringing) => rings.push(ringing),
  );
  t.after(() => {
    phone.close();
    globalThis.WebSocket = real;
  });
  const last = () => sockets.at(-1) as Socket;
  const cancelled = () => requests.filter(({ body }) => isCancelling(body)).map(({ url }) => url);
  return { phone, sockets, requests, rings, last, cancelled, cancelAnswers };
}

test("상대가 받으면 소리를 주고받고, 끊으면 알려 줘요", async (t) => {
  const { phone, requests, last } = turnOn(t);
  assert.equal(last().url, "ws://kat.example/v1/accounts/AC1/agent/listen?number=01000000001");
  const control = last();
  control.accept();
  const { id, line } = await phone.dial(MINHO, UNRECORDED);
  assert.equal(id, "CA1");
  assert.deepEqual(requests, [
    {
      url: "http://kat.example/v1/accounts/AC1/calls",
      body: { To: "01012345678", From: "01000000001", Timeout: 30, Record: false },
    },
  ]);

  const happened: string[] = [];
  line.onPickUp(() => happened.push("받음"));
  line.onAudio((audio) => happened.push(`소리 ${audio.length}`));
  line.onHangUp(() => happened.push("끊김"));
  control.gets({ event: "call.ringing", callId: "CA1" });
  assert.deepEqual(happened, []);
  control.gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  const media = last();
  media.accept();
  media.gets({ event: "start" });
  media.gets({ event: "media", media: { payload: Buffer.alloc(160).toString("base64") } });
  line.play(new Uint8Array([1, 2, 3]));
  line.clear();
  assert.deepEqual(media.sent, [
    { event: "media", media: { payload: "AQID" } },
    { event: "clear" },
  ]);
  media.gets({ event: "stop" });
  control.gets({ event: "call.ended", callId: "CA1", status: "completed" });
  assert.deepEqual(happened, ["받음", "소리 160", "끊김"]);
});

test("녹음할 통화인지를 걸 때마다 사업자에게 알려요", async (t) => {
  const { phone, requests, last } = turnOn(t);
  last().accept();
  await phone.dial(MINHO, { isRecorded: true });
  await phone.dial(MINHO, UNRECORDED);
  assert.deepEqual(
    requests.map(({ body }) => (body as { Record?: boolean }).Record),
    [true, false],
  );
});

test("상대가 받지 않은 것과 이어지지 못한 것을 나눠서 알려 줘요", async (t) => {
  const { phone, last } = turnOn(t);
  const control = last();
  control.accept();
  for (const [ending, hasFailed] of [
    [{ event: "call.ended", status: "no-answer" }, false],
    [{ event: "call.ended", status: "failed" }, true],
    [{ event: "call.failed" }, true],
  ] as const) {
    mock.timers.enable({ apis: ["setTimeout"] });
    const { line } = await phone.dial(MINHO, UNRECORDED);
    let hungUp = 0;
    line.onHangUp(() => {
      hungUp += 1;
    });
    control.gets({ ...ending, callId: "CA1" });
    assert.equal(hungUp, 1);
    assert.equal(line.hasFailed, hasFailed);
    mock.timers.tick(60_000);
    mock.timers.reset();
  }
});

test("걸었다는 답보다 끊겼다는 소식이 먼저 와도 놓치지 않아요", async (t) => {
  const { phone, last } = turnOn(t);
  last().accept();
  last().gets({ event: "call.failed", callId: "CA1" });
  const { line } = await phone.dial(MINHO, UNRECORDED);
  let hungUp = false;
  line.onHangUp(() => {
    hungUp = true;
  });
  await soon();
  assert.ok(hungUp);
});

test("울리는 동안 끊으면 사업자에게 취소해 달라고 해요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  last().accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  line.hangUp();
  assert.deepEqual(cancelled(), [CA1]);
});

test("상대가 받자마자 우리가 끊으면 한 번만 취소해 달라고 해요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  const control = last();
  control.accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  control.gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  line.hangUp();
  assert.deepEqual(cancelled(), [CA1]);
  assert.ok(!line.hasFailed);
});

test("상대가 받자마자 끊으면 잇던 소리 연결만 닫아요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  const control = last();
  control.accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  let hungUp = 0;
  line.onHangUp(() => {
    hungUp += 1;
    line.hangUp();
  });
  control.gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  const media = last();
  control.gets({ event: "call.ended", callId: "CA1", status: "completed" });
  assert.equal(hungUp, 1);
  assert.equal(media.readyState, 3);
  assert.deepEqual(cancelled(), []);
  assert.ok(!line.hasFailed);
});

test("상대가 받았는데 소리를 이을 수 없으면 말 없는 전화를 끊어요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  const control = last();
  control.accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  let hungUp = false;
  line.onHangUp(() => {
    hungUp = true;
  });
  control.gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  last().refuse();
  assert.deepEqual(cancelled(), [CA1]);
  assert.ok(hungUp);
  assert.ok(line.hasFailed);
});

test("다른 서버가 번호를 가져가면 울리던 전화를 끊어요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  last().accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  last().close(4409);
  assert.deepEqual(cancelled(), [CA1]);
  assert.ok(line.hasFailed);
});

test("전화기를 끄면 울리던 전화를 끊어요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  last().accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  phone.close();
  assert.deepEqual(cancelled(), [CA1]);
  assert.ok(line.hasFailed);
});

test("전화를 거는 사이에 전화기를 꺼도 끊어요", async (t) => {
  const { phone, cancelled, last } = turnOn(t);
  last().accept();
  const dialing = phone.dial(MINHO, UNRECORDED);
  phone.close();
  assert.ok((await dialing).line.hasFailed);
  assert.deepEqual(cancelled(), [CA1]);
});

test("끊어 달라는 부탁이 실패하면 다시 하고, 닿을 때까지 기다릴 수 있어요", async (t) => {
  const { phone, cancelled, cancelAnswers, last } = turnOn(t);
  last().accept();
  const reached = Promise.withResolvers<Response>();
  cancelAnswers.push(Promise.resolve(new Response("", { status: 502 })), reached.promise);
  (await phone.dial(MINHO, UNRECORDED)).line.hangUp();
  let isSettled = false;
  const settling = phone.settled().then(() => {
    isSettled = true;
  });
  await later(700);
  assert.deepEqual(cancelled(), [CA1, CA1]);
  assert.ok(!isSettled);
  reached.resolve(new Response(""));
  await settling;
  assert.equal(cancelled().length, 2);
});

test("끝내 끊지 못한 전화를 상대가 받으면 그때 다시 끊어요", async (t) => {
  t.mock.method(console, "error", () => {});
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { phone, sockets, cancelled, cancelAnswers, last } = turnOn(t);
  last().accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  for (const _ of [1, 2, 3]) cancelAnswers.push(Promise.resolve(new Response("", { status: 502 })));
  line.hangUp();
  for (const _ of [1, 2, 3]) {
    await soon();
    mock.timers.tick(2000);
  }
  await phone.settled();
  assert.equal(cancelled().length, 3);
  last().gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  assert.deepEqual([cancelled().length, sockets.length], [4, 1]);
});

test("다른 서버가 걸던 전화를 상대가 받으면 바로 끊어요", (t) => {
  const { cancelled, sockets, last } = turnOn(t);
  last().accept();
  last().gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  assert.deepEqual(cancelled(), [CA1]);
  assert.equal(sockets.length, 1);
});

test("연결된 통화를 끊으면 소리 연결만 닫아요", async (t) => {
  const { phone, requests, last } = turnOn(t);
  const control = last();
  control.accept();
  const { line } = await phone.dial(MINHO, UNRECORDED);
  control.gets({ event: "call.outbound_ready", callId: "CA1", mediaUrl: "wss://media.example" });
  last().accept();
  line.hangUp();
  assert.equal(last().readyState, 3);
  assert.equal(requests.length, 1);
});

test("걸려 온 전화를 받거나 거절해요", (t) => {
  const { rings, sockets, last } = turnOn(t);
  const control = last();
  control.accept();
  const ring = { event: "call.incoming", from: "01012345678", mediaUrl: "wss://media.example" };
  control.gets({ ...ring, callId: "CA1" });
  control.gets({ ...ring, callId: "CA2", callerIdRestricted: true });
  control.gets({ ...ring, callId: "CA3", from: "anonymous" });
  assert.deepEqual(
    rings.map(({ from }) => from),
    [MINHO, null, null],
  );
  rings[0]?.accept();
  assert.equal(sockets.length, 2);
  rings[1]?.decline("stranger");
  rings[2]?.decline("busy");
  assert.deepEqual(control.sent, [
    { event: "call.accept", callId: "CA1" },
    { event: "call.reject", callId: "CA2", reason: "rejected" },
    { event: "call.reject", callId: "CA3", reason: "busy" },
  ]);
});

test("걸려 온 전화를 받기 전에 상대가 끊으면 알려 줘요", (t) => {
  const { rings, last } = turnOn(t);
  last().accept();
  last().gets({ event: "call.incoming", callId: "CA1", mediaUrl: "wss://media.example" });
  let gaveUp = 0;
  rings[0]?.onGiveUp(() => {
    gaveUp += 1;
  });
  last().gets({ event: "call.ended", callId: "CA1", status: "canceled" });
  assert.equal(gaveUp, 1);
});

test("거절한 전화를 하고 있는 통화로 치지 않아서, 새 연결로 갈아탈 수 있어요", (t) => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  t.after(() => mock.timers.reset());
  const { rings, sockets, last } = turnOn(t);
  last().accept();
  last().gets({ event: "call.incoming", callId: "CA1", mediaUrl: "wss://media.example" });
  rings[0]?.onGiveUp(() => {});
  rings[0]?.decline("busy");
  mock.timers.tick(15 * 60_000);
  assert.equal(sockets.length, 2);
});

test("끊기면 다시 붙되, 다른 서버가 번호를 가져갔으면 한참 기다려요", (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { sockets, last } = turnOn(t);
  last().accept();
  last().close(1006);
  mock.timers.tick(1000);
  assert.equal(sockets.length, 2);
  last().accept();
  last().close(4409);
  mock.timers.tick(60_000);
  assert.equal(sockets.length, 2);
  mock.timers.tick(5 * 60_000);
  assert.equal(sockets.length, 3);
});

test("다시 붙다가 거절당해도 계속 다시 붙고, 기다리던 전화는 붙자마자 걸어요", async (t) => {
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { phone, sockets, last } = turnOn(t);
  last().accept();
  assert.ok(phone.isConnected);
  last().close(1006);
  assert.ok(!phone.isConnected);
  const dialing = phone.dial(MINHO, UNRECORDED);
  mock.timers.tick(1000);
  last().refuse();
  mock.timers.tick(2000);
  assert.equal(sockets.length, 3);
  last().accept();
  assert.equal((await dialing).id, "CA1");
});

test("가끔 새 연결로 갈아타되, 새 연결이 열릴 때까지는 쓰던 연결로 받아요", (t) => {
  mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  t.after(() => mock.timers.reset());
  const { phone, sockets, rings, last } = turnOn(t);
  const [first] = sockets;
  const ring = { event: "call.incoming", callId: "CA1", mediaUrl: "wss://media.example" };
  first?.accept();
  mock.timers.tick(15 * 60_000);
  assert.equal(sockets.length, 2);
  last().refuse();
  assert.ok(phone.isConnected);
  first?.gets(ring);
  assert.equal(rings.length, 1);
  mock.timers.tick(1000);
  assert.equal(sockets.length, 3);
  // 사업자는 새 연결을 받으면서 예전 연결을 끊어요. 그 소식이 새 연결이 열렸다는 소식보다 먼저 오기도 해요.
  first?.close(4409);
  last().accept();
  assert.ok(phone.isConnected);
  mock.timers.tick(5 * 60_000);
  assert.equal(sockets.length, 3);
});
