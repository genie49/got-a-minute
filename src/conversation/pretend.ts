import { mock, type TestContext } from "node:test";
import { converse, type Moment, type Options } from "./conversation.ts";
import { BYTES_PER_MS, type Heard, type Message, type PhoneAudio, type Voice } from "./parts.ts";
import { PICKED_UP } from "./signs.ts";
import type { Said } from "./turn.ts";
import { wordsIn } from "./turn-taking.ts";

const FRAME_MS = 20;
const LOUD = 0x20;
const SILENT = 0xff;
/** 소리만으로는 말하는 줄 모를 만큼 작은 목소리예요. */
export const SOFT = 0xf0;
/** 스피커폰에서 되돌아온 친구의 목소리예요. 휴대전화가 100분의 1로 줄여요. */
export const ECHO = 0xf5;
/** 카페 소음이나 옆 사람의 말처럼 멀리서 나는 소리예요. 전화기에 대고 한 말의 9분의 1쯤 돼요. */
export const FAINT = 0xd0;
/** 찻길 옆처럼 말소리의 4분의 1쯤 되는 소음이에요. */
export const NOISY = 0xc0;
/** 사람도 친구도 낱말 하나를 이만큼에 말해요. */
export const WORD_MS = 300;

// 실제 서비스에서 잰 속도예요. 글은 0.3초마다 와요.
const HEAR_EVERY_MS = 300;
const SETTLE_MS = 220;
const LEFTOVER_FOR_MS = 900;
const THINK_MS = 370;
const VOICE_MS = 200;

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const settled = () => new Promise((resolve) => setImmediate(resolve));

/** 모델 대신, 마지막으로 들은 글을 보고 답해요. 오류를 돌려주면 답을 만들지 못한 거예요. */
export type Friend = (heard: string) => string | Error;

/** 가상 시계 위의 통화예요. 사용자가 말하는 소리와 글을 실제 속도로 흘려보내요. */
export class PretendCall {
  /** 모델이 답을 만들 때마다 받은 글이에요. */
  readonly asked: Message[][] = [];
  readonly moments: (Moment & { at: number })[] = [];
  readonly said: Promise<Said[]>;
  hasEnded = false;
  /** 확정한 뒤에, 조용한데도 마지막 낱말이 잠깐 한 번 더 적혀요. */
  hasLeftovers = false;
  /** 확정해 달라고 하고 이만큼 뒤부터 적혀요. */
  leftoverAfterMs = 650;
  /** 억양이 강해서, 확정하기 전에는 같은 말이 올 때마다 다르게 적혀요. */
  hasAccent = false;
  /** 확정하기 전에는 낱말 끝의 s가 빠져서 적혀요. */
  missesPlurals = false;
  /** 확정하면서 빈 글이 돼요. 한참 조용하다가 짧게 한 말이 가끔 이래요. */
  settlesEmpty = false;
  /** 확정된 글이 오기까지 걸리는 시간 */
  settleMs = SETTLE_MS;
  /** 확정해 달라는 말을 듣지 못해서, 확정된 글이 오지 않아요. */
  missesSettles = false;
  /** 받아쓰기 연결이 끊겼어요. 그동안 한 말은 다시 이어진 뒤에 적히고, 확정해 달라는 말은 사라져요. */
  isCutOff = false;
  /** 사용자의 목소리와, 말하지 않을 때 나는 소리 */
  voice = LOUD;
  background = SILENT;
  /** 글이 말보다 이만큼 늦게 와요. 가끔은 1초까지 늦어요. */
  lagMs = 250;
  /** 들은 말을 확정해 달라고 한 횟수 */
  settles = 0;
  private readonly friendSounds: { from: number; to: number }[] = [];
  private onHeard: (heard: Heard) => void = () => {};
  private onAudio: (audio: PhoneAudio) => void = () => {};
  private onPickUp = () => {};
  private onHangUp = () => {};
  /** 확정되지 않은 구간에서 한 말과, 말한 때 */
  private spoken: { word: string; at: number; finished: boolean }[] = [];
  /** 그중 확정하는 중인 말의 수. 뒤에 한 말은 확정된 다음에야 적혀요. */
  private settling = Infinity;
  private leftover = "";
  private isRespelled = false;
  /** 받아쓰기에 소리가 갔는지. 조용한 소리만 갔으면 그동안 한 말은 적히지 않아요. */
  private hasReachedEars = false;

  constructor(t: TestContext, friend: Friend, caller: Options["caller"] = "friend") {
    mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
    t.after(() => mock.timers.reset());
    this.said = converse(
      {
        line: {
          onPickUp: (listener) => {
            this.onPickUp = listener;
          },
          onAudio: (listener) => {
            this.onAudio = listener;
          },
          onHangUp: (listener) => {
            this.onHangUp = listener;
          },
          play: (audio) => this.play(audio),
          clear: () => this.clear(),
          hangUp: () => {
            this.hasEnded = true;
          },
        },
        ears: {
          listen: (onHeard) => {
            this.onHeard = onHeard;
            const hearing = setInterval(() => this.hear(), HEAR_EVERY_MS);
            return {
              hear: (audio) => {
                this.hasReachedEars ||= audio.some((byte) => byte !== SILENT);
              },
              settle: () => void this.settle(),
              close: () => clearInterval(hearing),
            };
          },
        },
        brain: {
          answer: (messages, signal) => {
            this.asked.push(structuredClone(messages));
            const heard = messages.at(-1)?.content ?? "";
            return write(heard === PICKED_UP ? "Hey! Got a minute?" : friend(heard), signal);
          },
        },
        voice: { speak },
      },
      {
        friend: "You are a friend.",
        caller,
        whenLost: "Sorry, what was that?",
        now: Date.now,
        onMoment: (moment) => this.moments.push({ ...moment, at: Date.now() }),
      },
    );
  }

  async pickUp(): Promise<void> {
    await this.pass(1000);
    this.onPickUp();
  }

  hangUp(): Promise<void> {
    this.onHangUp();
    return this.pass(0);
  }

  /** 시간을 흘려보내요. 그동안 사용자 쪽에서는 이 소리가 나요. */
  async pass(ms: number, sound = this.background): Promise<void> {
    for (let passed = 0; passed < ms; passed += FRAME_MS) {
      this.onAudio(new Uint8Array(FRAME_MS * BYTES_PER_MS).fill(sound));
      mock.timers.tick(FRAME_MS);
      await settled();
    }
    await settled();
  }

  noise(ms: number): Promise<void> {
    return this.pass(ms, LOUD);
  }

  /** 사용자가 말해요. finished가 false면 말끝을 맺지 않아요. */
  async says(text: string, finished = true): Promise<void> {
    const words = text.split(" ");
    for (const [index, word] of words.entries()) {
      this.hasReachedEars = false;
      await this.pass(WORD_MS, this.voice);
      if (!this.hasReachedEars) continue;
      const isLast = index === words.length - 1;
      this.spoken.push({ word, at: Date.now(), finished: isLast && finished });
    }
  }

  /** 친구 목소리가 난 때예요. 바로 이어진 소리는 하나로 합쳐요. */
  get friendSpoke(): { from: number; to: number }[] {
    return this.friendSounds.filter((sound) => sound.to > sound.from);
  }

  get isFriendSpeaking(): boolean {
    return (this.friendSpoke.at(-1)?.to ?? 0) > Date.now();
  }

  count(type: Moment["type"]): number {
    return this.moments.filter((moment) => moment.type === type).length;
  }

  private play(audio: PhoneAudio): void {
    const last = this.friendSounds.at(-1);
    const from = Math.max(last?.to ?? 0, Date.now());
    const to = from + audio.length / BYTES_PER_MS;
    if (last?.to === from) last.to = to;
    else this.friendSounds.push({ from, to });
  }

  private clear(): void {
    const last = this.friendSounds.at(-1);
    if (last) last.to = Math.min(last.to, Date.now());
  }

  private hear(): void {
    if (this.isCutOff) return;
    const spoken = this.spoken.slice(0, this.settling);
    const heard = spoken.filter(({ at }) => at <= Date.now() - this.lagMs);
    let text = heard.map(({ word }) => word).join(" ") || this.leftover;
    if (!text) return;
    if (this.missesPlurals) text = text.replace(/s\b/g, "");
    this.isRespelled = this.hasAccent && !this.isRespelled;
    this.onHeard({
      text: this.isRespelled ? respell(text) : text,
      finished: heard.at(-1)?.finished ?? true,
      settled: false,
    });
  }

  private async settle(): Promise<void> {
    this.settles += 1;
    const order = this.settles;
    if (this.missesSettles || this.isCutOff) return;
    this.settling = this.spoken.length;
    await later(this.settleMs);
    const spoken = this.spoken.splice(0, this.settling);
    this.settling = Infinity;
    const text = spoken.map(({ word }) => word).join(" ");
    const last = spoken.at(-1);
    const isEmpty = this.settlesEmpty || !last;
    this.onHeard({ text: isEmpty ? "" : text, finished: !isEmpty && last.finished, settled: true });
    if (!this.hasLeftovers || !last) return;
    await later(this.leftoverAfterMs - SETTLE_MS);
    if (order !== this.settles) return;
    this.leftover = this.hasAccent ? respell(last.word) : last.word;
    await later(LEFTOVER_FOR_MS);
    this.leftover = "";
  }
}

/** 억양이 강하면 "home"이 "홈"으로 적히기도 하는 것처럼, 낱말을 다르게 적어요. */
function respell(text: string): string {
  return text.replace(/\p{L}+/gu, (word) => [...word].reverse().join(""));
}

async function* write(reply: string | Error, signal: AbortSignal): AsyncIterable<string> {
  await later(THINK_MS);
  if (reply instanceof Error) throw reply;
  for (const piece of reply.match(/.{1,6}/g) ?? []) {
    signal.throwIfAborted();
    yield piece;
    await later(5);
  }
}

const speak: Voice["speak"] = async function* (sentences, signal) {
  let endsAtMs = 0;
  for await (const sentence of sentences) {
    await later(VOICE_MS);
    for (const text of sentence.trim().split(" ")) {
      signal.throwIfAborted();
      if (text === "(silence)") throw new Error("the voice broke");
      endsAtMs += WORD_MS;
      yield {
        audio: new Uint8Array(WORD_MS * BYTES_PER_MS).fill(LOUD),
        words: wordsIn(text).length ? [{ text, endsAtMs }] : [],
      };
      await later(20);
    }
  }
};
