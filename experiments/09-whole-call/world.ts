// 전화 사업자, 듣기, 말하기, 모델을 흉내 내요. 우리 컴퓨터 안에서만 돌지만 연결은 모두 진짜 소켓이에요.
import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttp2Server, type ServerHttp2Stream } from "node:http2";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { json } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import { BYTES_PER_MS } from "../../src/conversation/parts.ts";
import { Peer } from "./peer.ts";

/** 실제 서비스에서 잰 것과 비슷하게 늦어요. */
const HEARD_AFTER_MS = 250;
const SETTLED_AFTER_MS = 250;
const SPOKEN_AFTER_MS = 180;
const ANSWERED_AFTER_MS = 200;
const FRAME_MS = 20;
const LETTER_MS = 60;
/** 말을 마쳤다고 보는 조용한 시간 */
const DONE_MS = 700;

export interface Script {
  /** 친구가 할 말 */
  answer(heard: string): string;
  /** 끝난 통화를 되짚은 답. 채울 칸의 이름을 보고 정해요. */
  review(blanks: string[], call: string): object;
}

export interface Dialed {
  id: string;
  from: string;
  to: string;
}

export async function until<Found>(
  what: string,
  check: () => Promise<Found> | Found,
  withinMs = 20_000,
): Promise<NonNullable<Found>> {
  const late = performance.now() + withinMs;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (performance.now() > late) throw new Error(`기다려도 되지 않아요: ${what}`);
    await sleep(FRAME_MS);
  }
}

// ---- 소리 ----

/** μ-law 소리의 크기예요. 말소리는 6000쯤, 방 안의 소리는 60쯤이 돼요. */
const VOICE = 5;
const ROOM = 0;

function noise(ms: number, loudness: number): Buffer {
  const audio = randomBytes(ms * BYTES_PER_MS);
  return Buffer.from(audio.map((byte) => ~((byte & 0x8f) | (loudness << 4))));
}

function framesOf(audio: Buffer): Buffer[] {
  const size = FRAME_MS * BYTES_PER_MS;
  return Array.from({ length: Math.ceil(audio.length / size) }, (_, i) =>
    audio.subarray(i * size, (i + 1) * size),
  );
}

/** 같은 소리는 두 번 나오지 않아서, 어느 낱말의 끝소리인지 적어 두면 듣는 쪽이 알아들어요. */
const WORDS = new Map<string, string>();

function soundOf(text: string): Buffer[] {
  return text.split(" ").flatMap((word, i, words) => {
    const voice = framesOf(noise(word.length * LETTER_MS, VOICE));
    WORDS.set(String(voice.at(-1)?.toString("base64")), word);
    const pauseMs = /[,.!?]$/.test(word) ? 200 : 40;
    return i === words.length - 1 ? voice : [...voice, ...framesOf(noise(pauseMs, ROOM))];
  });
}

/** 정한 만큼 늦게, 그래도 맡긴 순서대로 보내요. */
function lateSender(peer: Peer): (lateMs: number, message: object) => void {
  let last = Promise.resolve();
  return (lateMs, message) => {
    const isTime = sleep(lateMs);
    last = last.then(() => isTime).then(() => peer.send(message));
  };
}

/** 사용자의 전화기예요. 20ms마다 마이크 소리를 보내고, 받은 소리를 실제 속도로 틀어요. */
export class Caller {
  /** 말을 마치고 친구의 첫소리가 들릴 때까지 */
  readonly waitsMs: number[] = [];
  /** 친구가 말하다가 소리가 모자라서 끊긴 틈 */
  readonly holesMs: number[] = [];
  /** 재생하지 않은 소리를 버리라고 한 횟수. 친구가 하던 말을 멈춘 거예요. */
  clears = 0;
  private readonly peer: Peer;
  private readonly speaker: Buffer[] = [];
  private readonly microphone: Buffer[] = [];
  private friendMs = 0;
  private friendSpokeAt = Number.NEGATIVE_INFINITY;
  private finishedAt: number | undefined;

  constructor(peer: Peer) {
    this.peer = peer;
    peer.onMessage = (message) => {
      const { event, media } = message as { event: string; media?: { payload: string } };
      if (media) this.speaker.push(...framesOf(Buffer.from(media.payload, "base64")));
      if (event !== "clear") return;
      this.clears += 1;
      this.speaker.length = 0;
    };
    peer.send({ event: "connected" });
    peer.send({ event: "start" });
    void this.run();
  }

  async say(text: string): Promise<void> {
    this.microphone.push(...soundOf(text));
    await until("말을 마치기", () => this.microphone.length === 0 || this.peer.isClosed);
    this.finishedAt = performance.now();
  }

  /** 친구가 말하기 시작해서 이만큼 말할 때까지 기다려요. */
  async hearsFriend(ms: number): Promise<void> {
    const from = this.friendMs;
    await until("친구가 말하기", () => this.friendMs - from >= ms);
  }

  async friendIsDone(): Promise<void> {
    await this.hearsFriend(200);
    await until("친구가 말을 마치기", () => performance.now() - this.friendSpokeAt > DONE_MS);
  }

  hangUp(): void {
    this.peer.send({ event: "stop" });
  }

  /** 친구 쪽에서 전화를 끊어요. */
  async isHungUp(withinMs?: number): Promise<void> {
    await until("친구가 끊기", () => this.peer.isClosed, withinMs);
  }

  private async run(): Promise<void> {
    const startedAt = performance.now();
    for (let tick = 0; !this.peer.isClosed; tick += 1) {
      await sleep(startedAt + tick * FRAME_MS - performance.now());
      this.hear(this.speaker.shift(), performance.now());
      const payload = (this.microphone.shift() ?? noise(FRAME_MS, ROOM)).toString("base64");
      this.peer.send({ event: "media", media: { payload } });
    }
  }

  private hear(friend: Buffer | undefined, now: number): void {
    if (!friend) return;
    const quietMs = now - this.friendSpokeAt;
    if (this.finishedAt) this.waitsMs.push(now - this.finishedAt);
    else if (quietMs > 3 * FRAME_MS && quietMs < DONE_MS) this.holesMs.push(quietMs);
    this.finishedAt = undefined;
    this.friendSpokeAt = now;
    this.friendMs += friend.length / BYTES_PER_MS;
  }
}

// ---- 바깥 서비스 ----

export class World {
  readonly dialed: Dialed[] = [];
  readonly cancelled: string[] = [];
  readonly callers: Caller[] = [];
  /** 듣기 연결. 통화마다 하나예요. */
  readonly ears: Peer[] = [];
  /** 모델을 부를 때마다 앞에서 하나씩 꺼내 그대로 굴어요. */
  readonly brainTroubles: ("refuses" | "breaks" | "is slow")[] = [];
  /** 답을 물을 때마다 후보로 적은 모델들 */
  readonly brainModels: string[][] = [];
  /** 다음에 읽는 말은 이만큼만 읽고 끊겨요. */
  voiceBreaksAfterWords = Number.POSITIVE_INFINITY;
  /** 약속과 다른 요청이에요. */
  readonly strange: string[] = [];
  port = 0;
  http2Port = 0;
  private readonly script: Script;
  private readonly controls = new Map<string, Peer>();
  private readonly sounds = new Map<string, Peer>();
  /** 걸려 온 전화를 받았는지 거절했는지 */
  private readonly replies = new Map<string, string>();
  private calls = 0;

  constructor(script: Script) {
    this.script = script;
  }

  async open(): Promise<void> {
    const server = createServer((request, response) => this.serve(request, response));
    server.on("upgrade", (request, socket) => this.connect(request, socket));
    const http2 = createHttp2Server();
    http2.on("stream", (stream) => {
      stream.on("error", () => {});
      this.answer(stream).catch((error) => {
        // 우리 서버는 필요 없어진 답을 도중에 취소해요.
        if (!stream.destroyed) throw error;
      });
    });
    const [port, http2Port] = await Promise.all(
      [server, http2].map(async (one) => {
        await new Promise<void>((resolve) => one.listen(0, "127.0.0.1", resolve));
        one.unref();
        return (one.address() as AddressInfo).port;
      }),
    );
    Object.assign(this, { port, http2Port });
  }

  /** 이 번호로 오는 전화를 알려 줄 연결이에요. */
  control(number: string): Peer | undefined {
    const peer = this.controls.get(number.replaceAll("-", ""));
    return peer?.isClosed ? undefined : peer;
  }

  /** 상대가 전화를 받아요. */
  pickUp({ id, from }: Dialed): Promise<Caller> {
    this.tell(from, { event: "call.outbound_ready", callId: id, mediaUrl: this.soundOf(id) });
    return this.callerOn(id, from);
  }

  /** 상대가 받지 않아요. */
  reject({ id, from }: Dialed): void {
    this.tell(from, { event: "call.ended", callId: id, status: "rejected" });
  }

  /** 누가 친구에게 전화를 걸어요. 친구가 받지 않으면 undefined예요. */
  async ring(to: string, from: string): Promise<Caller | undefined> {
    const callId = this.newCall();
    this.tell(to, { event: "call.incoming", callId, from, mediaUrl: this.soundOf(callId) });
    const reply = await until("친구가 받거나 거절하기", () => this.replies.get(callId));
    return reply === "call.accept" ? this.callerOn(callId, to) : undefined;
  }

  private tell(number: string, message: object): void {
    const control = this.control(number);
    if (!control) throw new Error(`${number}에 붙은 연결이 없어요.`);
    control.send(message);
  }

  private soundOf(callId: string): string {
    return `ws://127.0.0.1:${this.port}/sound/${callId}`;
  }

  private newCall(): string {
    this.calls += 1;
    return `call-${this.calls}`;
  }

  private async callerOn(callId: string, friend: string): Promise<Caller> {
    const peer = await until("소리가 이어지기", () => this.sounds.get(callId));
    const ended = { event: "call.ended", callId, status: "completed" };
    void peer.closed.then(() => this.control(friend)?.send(ended));
    const caller = new Caller(peer);
    this.callers.push(caller);
    return caller;
  }

  private connect(request: IncomingMessage, socket: Duplex): void {
    const { pathname, searchParams } = new URL(request.url ?? "", "ws://world");
    const { authorization, "xi-api-key": elevenLabsKey } = request.headers;
    const peer = new Peer(request, socket);
    const isKnown = pathname.startsWith("/sound/") || (authorization ?? elevenLabsKey);
    if (!isKnown) this.strange.push(`키 없이 붙었어요: ${pathname}`);
    const format = searchParams.get("audio_format") ?? searchParams.get("output_format");
    if (elevenLabsKey && format !== "ulaw_8000")
      this.strange.push(`전화 소리가 아니에요: ${format}`);
    if (pathname.startsWith("/sound/")) this.sounds.set(pathname.slice("/sound/".length), peer);
    else if (pathname.endsWith("/agent/listen")) this.watch(searchParams.get("number") ?? "", peer);
    else if (pathname === "/v1/speech-to-text/realtime") this.listen(peer);
    else if (pathname === "/v1/text-to-dialogue/stream-input") this.speak(peer);
    else this.strange.push(`모르는 연결이에요: ${pathname}`);
  }

  /** 번호 하나에는 연결 하나만 붙어요. 새로 붙으면 먼저 있던 연결이 끊겨요. */
  private watch(number: string, peer: Peer): void {
    this.control(number)?.close(4409);
    this.controls.set(number, peer);
    peer.onMessage = (message) => {
      const { event, callId } = message as { event: string; callId: string };
      this.replies.set(callId, event);
    };
  }

  private listen(peer: Peer): void {
    const send = lateSender(peer);
    let words: string[] = [];
    this.ears.push(peer);
    send(0, { message_type: "session_started" });
    peer.onMessage = (message) => {
      const { audio_base_64: audio, commit } = message as {
        audio_base_64: string;
        commit: boolean;
      };
      const frames = framesOf(Buffer.from(audio, "base64"));
      const heard = frames.flatMap((frame) => WORDS.get(frame.toString("base64")) ?? []);
      words.push(...heard);
      const text = words.join(" ");
      if (heard.length) send(HEARD_AFTER_MS, { message_type: "partial_transcript", text });
      if (!commit) return;
      send(SETTLED_AFTER_MS, { message_type: "committed_transcript", text });
      words = [];
    };
  }

  private speak(peer: Peer): void {
    const send = lateSender(peer);
    peer.onMessage = (message) => {
      const { inputs = [], close_socket: isLast } = message as {
        inputs?: { text: string }[];
        close_socket?: boolean;
      };
      for (const word of inputs.flatMap(({ text }) => text.match(/\S+\s*/g) ?? [])) {
        this.voiceBreaksAfterWords -= 1;
        if (this.voiceBreaksAfterWords < 0) {
          this.voiceBreaksAfterWords = Number.POSITIVE_INFINITY;
          peer.onMessage = () => {};
          setTimeout(() => peer.drop(), SPOKEN_AFTER_MS + 100);
          return;
        }
        const chars = [...word];
        const alignment = {
          chars,
          char_start_times_ms: chars.map((_, i) => i * LETTER_MS),
          char_durations_ms: chars.map(() => LETTER_MS),
        };
        const audio = noise(chars.length * LETTER_MS, VOICE).toString("base64");
        send(SPOKEN_AFTER_MS, { audio, alignment });
      }
      if (isLast) send(SPOKEN_AFTER_MS, { is_final: true });
    };
  }

  /** 통화 중에 답을 만드는 모델이에요. */
  private async answer(stream: ServerHttp2Stream): Promise<void> {
    const { messages, models } = (await json(stream)) as {
      messages: { content: string }[];
      models: string[];
    };
    this.brainModels.push(models);
    const trouble = this.brainTroubles.shift();
    if (trouble === "refuses") {
      stream.respond({ ":status": 500 });
      stream.end("{}");
      return;
    }
    stream.respond({ ":status": 200, "content-type": "text/event-stream" });
    stream.write(": OPENROUTER PROCESSING\n\n");
    await sleep(trouble === "is slow" ? 5000 : ANSWERED_AFTER_MS);
    // 앞줄에는 서버가 모델에게만 일러둔 말이 붙기도 해요. 사용자가 한 말은 마지막 줄이에요.
    const heard = messages.at(-1)?.content.split("\n").at(-1) ?? "";
    const pieces = this.script.answer(heard).split(/(?<= )/);
    const chunks =
      trouble === "breaks"
        ? [{ error: { message: "example" } }]
        : pieces.map((content) => ({ choices: [{ delta: { content } }] }));
    for (const chunk of chunks) stream.write(`data: ${JSON.stringify(chunk)}\n\n`);
    stream.end("data: [DONE]\n\n");
  }

  private async serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = (await json(request)) as {
      To: string;
      From: string;
      messages: { content: string }[];
      response_format: { json_schema: { schema: { properties: object } } };
    };
    const reply = (status: number, answer: object) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(answer));
    };
    const { url = "" } = request;
    const call = this.dialed.find(({ id }) => url.endsWith(`/calls/${id}`));
    if (!request.headers.authorization) this.strange.push(`키 없이 불렀어요: ${url}`);
    if (call) {
      this.cancelled.push(call.id);
      reply(200, {});
      this.tell(call.from, { event: "call.ended", callId: call.id, status: "canceled" });
    } else if (url.endsWith("/calls")) {
      const id = this.newCall();
      this.dialed.push({ id, to: body.To, from: body.From });
      reply(201, { callId: id });
    } else if (url === "/api/v1/chat/completions") {
      const blanks = Object.keys(body.response_format.json_schema.schema.properties);
      const content = JSON.stringify(
        this.script.review(blanks, body.messages.at(-1)?.content ?? ""),
      );
      reply(200, { choices: [{ message: { content } }] });
    } else {
      this.strange.push(`모르는 요청이에요: ${url}`);
      reply(404, {});
    }
  }
}
