import { Loudness } from "./loudness.ts";
import { NoiseGate } from "./noise-gate.ts";
import type { Brain, Ears, Heard, Line, Listening, Message, Voice } from "./parts.ts";
import { Reply } from "./reply.ts";
import { CALLED_YOU, callRules, MISSED, PICKED_UP, QUIET } from "./signs.ts";
import { Speaker } from "./speaker.ts";
import { type Said, Turn } from "./turn.ts";
import { isAcknowledgement, onlyRepeats, sameWords } from "./turn-taking.ts";

/** 계속 들을지, 이제 말할지를 이 간격으로 다시 정해요. */
const STEP_MS = 20;

/** 말이 이만큼 멎었는데 문장을 끝맺은 것 같으면, 아직 확정되지 않은 글로도 답을 준비해 둬요. */
const PAUSE_MS = 300;
/**
 * 말이 이만큼 멎으면 그때까지 들은 말을 확정해 달라고 해요. 확정된 글은 0.25초쯤 뒤에 와요. 더 일찍
 * 확정하면 낱말 사이에서 잠깐 쉴 때마다 말이 토막 나서, "rice balls"가 "nice balls"로 적히기도 해요.
 */
const SETTLE_AFTER_MS = 600;
/**
 * 문장을 끝맺은 것 같으면 이만큼, 하다 만 것 같으면 더 기다렸다가 말해요. 끝맺었는지는 받아쓰기도
 * 가끔 틀려서, 정말 하다 만 말이면 모델이 답하지 않고 더 들어요.
 */
const FINISHED_MS = 900;
const UNFINISHED_MS = 1500;
/** 사용자가 문장 중간에 막혀서 이만큼 조용하면 친구가 거들 말을 준비해요. */
const STUCK_MS = 2500;
/** 말이 끝난 줄 알고 잘못 들어갈 때마다 더 기다리고, 잘 주고받을 때마다 조금씩 다시 빨라져요. */
const MORE_PATIENCE = 1.4;
const LESS_PATIENCE = 0.95;
const MOST_PATIENCE = 1.8;

// 확정하기 전의 글은 소리보다 늦게 와요. 실제로 재 보면 말이 멎고 0.2~1초 뒤에 다 왔어요.
/** 말이 멎고 이만큼 지나서 온 글에는 대개 마지막 낱말까지 들어 있어요. */
const TEXT_LAG_MS = 300;
/** 이만큼 지나면 더 올 글이 없어요. */
const TEXT_DUE_MS = 1100;
/** 소리와 글이 이만큼 따로 놀면 둘 중 하나는 말이 아니에요. */
const UNRELATED_MS = 1500;
/** 확정된 글이 이만큼 안 오면, 그때까지 온 글을 믿고 답해요. */
const SETTLE_WITHIN_MS = 1000;
/** 이만큼 안 오면 잃어버린 거라서, 다음에 말이 멎을 때 다시 확정해 달라고 해요. */
const SETTLE_LOST_MS = 3000;
/** 확정한 말이 한 번 더 적힐 때가 있어요. 거의 확정해 달라고 한 지 이만큼 안에 그래요. */
const LEFTOVERS_MS = 2500;

/** 친구가 말하는 중에 사용자의 말소리가 이만큼 이어지면, 글이 오기 전이라도 일단 멈춰요. */
const CUTTING_IN_MS = 600;
/** 멈췄는데 끼어든 게 아니었던 일이 이만큼 쌓이면, 그 통화에서는 글이 올 때만 멈춰요. */
const MOST_FALSE_ALARMS = 2;
/** 친구 말을 이만큼도 듣기 전에 한 말은, 끼어든 게 아니라 하던 말을 이어 한 거예요. */
const REACTION_MS = 800;
/** 친구 말이 끝나기 직전에 겹친 "yeah"는 맞장구가 아니라 대답이에요. */
const OVERLAPPED_ANSWER_MS = 700;

/** 사용자가 인사했거나 먼저 건 전화면 이만큼, 전화를 받고 말이 없으면 조금 더 있다가 첫마디를 해요. */
const HELLO_MS = 400;
const PICKED_UP_MS = 1200;
/** 둘 다 이만큼 조용하면 친구가 다시 말을 걸고, 거듭 답이 없으면 끊어요. */
const AWKWARD_MS = 7000;
const MOST_NUDGES = 2;
/** 말소리가 이만큼 났는데 글이 오지 않으면, 한마디를 놓친 것일 수 있어서 더 일찍 되물어요. */
const SHORTEST_WORD_MS = 200;
/** 작별 인사를 하고 이만큼 조용하면 끊어요. */
const GOODBYE_MS = 1500;

export interface Parts {
  line: Line;
  ears: Ears;
  brain: Brain;
  voice: Voice;
}

export interface Options {
  /** 친구가 누구인지, 친구가 건 전화면 왜 걸었는지도 알려 주는 글이에요. */
  friend: string;
  /** 전화를 건 쪽이에요. 사용자가 걸었으면 친구가 받으면서 먼저 말해요. */
  caller: "friend" | "user";
  /** 답을 만들지 못했을 때 대신 하는 말이에요. */
  whenLost: string;
  onMoment?: (moment: Moment) => void;
  now?: () => number;
}

/** 통화 중에 일어난 일이에요. 속도를 재고 문제를 찾을 때 봐요. */
export type Moment =
  | { type: "drafting" | "dropped"; to: string }
  | { type: "started"; to: string; quietMs: number }
  | { type: "held" | "went on" }
  | { type: "finished"; text: string }
  | { type: "gave way"; heard: string; heardMs: number; by: string; asOneTurn: boolean }
  | { type: "lost"; error: unknown }
  | { type: "ended"; because: Ending };

export type Ending = "friend hung up" | "user hung up" | "nobody answers" | "lost";

interface Talking {
  turn: Turn;
  reply: Reply;
}

/**
 * 전화가 울리는 순간부터 끊을 때까지의 대화예요. 울리는 동안 첫마디를 준비하고,
 * 통화가 끝나면 오간 말을 돌려줘요.
 */
export function converse(parts: Parts, options: Options): Promise<Said[]> {
  return new Conversation(parts, options).untilEnd();
}

class Conversation {
  private readonly parts: Parts;
  private readonly options: Options;
  private readonly now: () => number;
  private readonly listening: Listening;
  private readonly speaker: Speaker;
  private readonly loudness = new Loudness();
  private readonly gate = new NoiseGate();
  private readonly said: Said[] = [];
  private turn: Turn;
  /** 확정해 달라고 하고 기다리는 차례예요. 그동안 온 글은 친구가 말하기 시작했어도 이 차례의 것이에요. */
  private settling: Turn | null = null;
  /** 마지막으로 확정해 달라고 한 때 */
  private askedAt = Number.NEGATIVE_INFINITY;
  /** 그때 확정해 달라고 한 구간에서 가장 컸던 소리 */
  private askedLoudest = 0;
  /** 마지막으로 확정된 말과, 그 말을 확정해 달라고 한 때 */
  private lastSettled = { text: "", askedAt: Number.NEGATIVE_INFINITY };
  /** 말할 때를 기다리며 미리 만드는 답 */
  private draft: Reply | null = null;
  /** 지금 하고 있는 말과, 그 말을 하게 한 차례 */
  private talking: Talking | null = null;
  private patience = 1;
  private falseAlarms = 0;
  private nudges = 0;
  private isLeaving = false;
  private isLost = false;
  /** 전화를 받았거나 친구가 말을 마친 때 */
  private floorOpenAt = 0;
  private end: (because: Ending) => void = () => {};

  constructor(parts: Parts, options: Options) {
    this.parts = parts;
    this.options = options;
    this.now = options.now ?? (() => performance.now());
    this.turn = new Turn(options.caller === "user" ? CALLED_YOU : PICKED_UP);
    this.listening = parts.ears.listen(
      (heard) => this.hear(heard),
      (error) => this.giveUp(error),
    );
    this.speaker = new Speaker(parts.line);
    this.draft = this.think();
  }

  async untilEnd(): Promise<Said[]> {
    const { line } = this.parts;
    let steps: NodeJS.Timeout | undefined;
    const because = await new Promise<Ending>((resolve) => {
      this.end = resolve;
      line.onHangUp(() => resolve("user hung up"));
      line.onAudio((audio) => {
        this.loudness.hear(audio, this.now());
        for (const sound of this.gate.pass(audio)) this.listening.hear(sound);
      });
      line.onPickUp(() => {
        this.floorOpenAt = this.now();
        steps = setInterval(() => this.step(), STEP_MS);
      });
    });
    clearInterval(steps);
    if (this.talking) this.rememberCutShort(this.talking, this.speaker.stop(this.now()));
    // 끝내 받지 않은 전화에서는 아무 말도 오가지 않았어요.
    if (steps) this.said.push(...this.turn.said());
    this.draft?.abandon();
    this.listening.close();
    line.hangUp();
    this.tell({ type: "ended", because });
    return this.said;
  }

  private step(): void {
    const now = this.now();
    if (now - this.askedAt > SETTLE_LOST_MS) this.settling = null;
    if (this.talking) this.keepTalking(this.talking, now);
    else this.keepListening(now);
    if (!this.speaker.step(now) || !this.talking) return;
    const { turn } = this.talking;
    this.tell({ type: "started", to: turn.text, quietMs: now - this.quietSince(turn, now) });
  }

  // ---- 듣기 ----

  private hear(heard: Heard): void {
    const now = this.now();
    const turn = this.settling ?? this.turn;
    // 확정을 기다리는 동안 온 글은, 늦게 와도 확정해 달라고 하기 전에 한 말이에요.
    const saidBy = this.settling ? this.askedAt : now;
    const text = turn.hear(this.isDoubtful(heard, now) ? { ...heard, text: "" } : heard, saidBy);
    if (!heard.settled) return;
    this.settling = null;
    if (!text) return;
    this.lastSettled = { text, askedAt: this.askedAt };
    this.loudness.getUsedTo(this.askedLoudest);
  }

  /**
   * 사용자가 한 말로 믿기 어려운 글인지예요. 조용하거나 멀리서 다른 사람이 말할 때도 "Hmm" 같은 글이
   * 적혀서, 그런 글은 확정돼야 믿어요. 방금 확정한 말은 곧 한 번 더 적히기도 해요. 억양이 강하면 "home"이
   * "홈"으로 적히기도 해서, 그 뒤로 말소리가 없었으면 다른 낱말이어도 믿지 않아요.
   */
  private isDoubtful({ text, settled }: Heard, now: number): boolean {
    if (this.settling && settled) return false;
    const { lastSettled, loudness } = this;
    if (loudness.isFarAway(this.settling ? this.askedLoudest : loudness.loudest)) return true;
    if (now - lastSettled.askedAt > LEFTOVERS_MS) return false;
    return loudness.lastAt < lastSettled.askedAt || onlyRepeats(text, lastSettled.text);
  }

  private keepListening(now: number): void {
    const { turn } = this;
    if (this.draft && !this.answers(this.draft, turn)) this.dropDraft(this.draft);
    const quietMs = now - this.quietSince(turn, now);
    if (this.isTimeToSettle(quietMs, now)) this.settle(now);
    // 문장이 끝난 글이 와 있으면 넷 중 셋은 그대로 확정돼요.
    const isSure = turn.finished || !this.mayStillChange(now);
    if (quietMs >= PAUSE_MS && turn.needsAnswer && isSure) this.draft ??= this.think();
    if (!turn.needsAnswer) {
      this.sitInSilence(quietMs, now);
      return;
    }
    const { draft } = this;
    if (draft?.keepsListening && !turn.isStuck) this.letThemFinish(quietMs);
    else if (draft?.keepsListening || draft?.hasFailed) this.recover(draft);
    else if (draft?.isReady && this.isTimeToTalk(draft, quietMs, now))
      this.startTalking(draft, now);
  }

  private isTimeToSettle(quietMs: number, now: number): boolean {
    const { turn } = this;
    const { lastAt } = this.loudness;
    if (this.settling) return false;
    if (turn.isOpen && turn.hasWords) return quietMs >= SETTLE_AFTER_MS;
    // 믿을 만한 글이 없어도, 말소리가 났으면 확정해서 정말 한 말인지 봐요.
    const spoke = lastAt > Math.max(this.floorOpenAt, this.askedAt);
    return spoke && now - lastAt >= SETTLE_AFTER_MS;
  }

  private settle(now: number): void {
    this.settling = this.turn;
    this.askedAt = now;
    this.askedLoudest = this.loudness.startOver();
    this.listening.settle();
  }

  /** 확정된 글이 아직 오지 않아서, 지금까지 온 글이 바뀔 수 있어요. */
  private mayStillChange(now: number): boolean {
    return this.settling ? now - this.askedAt < SETTLE_WITHIN_MS : this.turn.isOpen;
  }

  private isTimeToTalk(draft: Reply, quietMs: number, now: number): boolean {
    const { turn } = this;
    if (!draft.to) {
      const isGreeted = turn.hasWords || turn.note === CALLED_YOU;
      return quietMs >= (isGreeted ? HELLO_MS : PICKED_UP_MS);
    }
    if (this.mayStillChange(now)) return false;
    return quietMs >= Math.max(FINISHED_MS * this.patience, turn.finished ? 0 : UNFINISHED_MS);
  }

  /** 아직 말을 못 끝낸 것 같아서 기다려요. 오래 막혀 있으면 거들어요. */
  private letThemFinish(quietMs: number): void {
    if (quietMs < STUCK_MS) return;
    this.turn.isStuck = true;
    this.draft = this.think();
  }

  private sitInSilence(quietMs: number, now: number): void {
    if (this.isLeaving) {
      if (quietMs >= GOODBYE_MS) this.end("friend hung up");
      return;
    }
    const { lastAt, since } = this.loudness;
    const isLongEnough = lastAt - Math.max(since, this.floorOpenAt) >= SHORTEST_WORD_MS;
    const isVoice = isLongEnough && !this.loudness.isFarAway(this.askedLoudest);
    const isMissed = isVoice && this.nudges < MOST_NUDGES;
    if (quietMs < AWKWARD_MS && !(isMissed && now - lastAt >= STUCK_MS)) return;
    if (this.nudges === MOST_NUDGES) this.end("nobody answers");
    this.nudges += 1;
    this.turn = new Turn(isMissed ? MISSED : QUIET);
  }

  /** 사용자가 말을 멈춘 때예요. 소리로 재는 게 가장 빠르고, 소리와 글이 따로 놀면 글을 믿어요. */
  private quietSince({ changedAt }: Turn, now: number): number {
    const { lastAt, brokeSilenceAt } = this.loudness;
    let quietSince = lastAt;
    const isTooSoft = changedAt - lastAt > UNRELATED_MS;
    const isNoise = now - Math.max(changedAt, brokeSilenceAt) > UNRELATED_MS;
    if (isTooSoft) quietSince = changedAt;
    else if (isNoise) quietSince = Math.min(lastAt, changedAt);
    return Math.max(this.floorOpenAt, quietSince);
  }

  // ---- 답 준비하기 ----

  private think(): Reply {
    const { brain, voice } = this.parts;
    this.tell({ type: "drafting", to: this.turn.text });
    return new Reply(brain, voice, this.messages(), this.turn.text);
  }

  /** 만들어 둔 답이 지금까지 들은 말에도 맞는지예요. */
  private answers(reply: Reply, turn: Turn): boolean {
    // 전화가 이어지자마자 하는 인사에는 준비해 둔 첫마디가 그대로 맞아요.
    return sameWords(reply.to, turn.text) || (turn.isOnlyHello && !reply.to);
  }

  private dropDraft(draft: Reply): void {
    draft.abandon();
    this.draft = null;
    this.tell({ type: "dropped", to: draft.to });
  }

  private messages(): Message[] {
    const system = `${this.options.friend}\n\n${callRules(!this.turn.isStuck)}`;
    const messages: Message[] = [{ role: "system", content: system }];
    for (const { who, text } of [...this.said, ...this.turn.said()]) {
      const role = who === "friend" ? "assistant" : "user";
      const last = messages.at(-1);
      if (last?.role === role) last.content += `\n${text}`;
      else messages.push({ role, content: text });
    }
    return messages;
  }

  /** 답을 만들지 못했어요. 준비해 둔 말로 한 번 넘기고, 또 그러면 전화를 끊어요. */
  private recover(draft: Reply): void {
    if (this.isLost) {
      this.giveUp(draft.error);
      return;
    }
    this.tell({ type: "lost", error: draft.error });
    this.isLost = true;
    const { whenLost } = this.options;
    const spare: Brain = {
      async *answer() {
        yield whenLost;
      },
    };
    this.draft = new Reply(spare, this.parts.voice, [], draft.to);
  }

  private giveUp(error: unknown): void {
    this.tell({ type: "lost", error });
    this.end("lost");
  }

  // ---- 말하기 ----

  private startTalking(reply: Reply, now: number): void {
    if (this.turn.hasWords) this.nudges = 0;
    // 첫마디는 확정하기 전에 말해요. 여기까지 들은 말이 다음 차례에 또 들리지 않게 끊어 둬요.
    if (!this.settling && this.turn.isOpen) this.settle(now);
    this.talking = { turn: this.turn, reply };
    this.turn = new Turn();
    this.draft = null;
    this.speaker.start(reply);
  }

  private keepTalking(talking: Talking, now: number): void {
    const { speaker } = this;
    if (!isAcknowledgement(this.turn.text)) {
      this.giveWay(talking, now);
    } else if (speaker.hasFinished(now)) {
      this.finishTalking(talking, now);
    } else if (this.seemsToCutIn(now)) {
      if (!speaker.isHolding) this.tell({ type: "held" });
      speaker.hold(now);
    } else if (speaker.isHolding) {
      this.falseAlarms += 1;
      this.tell({ type: "went on" });
      speaker.resume();
    }
  }

  /** 글은 아직 안 왔지만, 소리로 보면 사용자가 끼어드는 것 같은지예요. */
  private seemsToCutIn(now: number): boolean {
    const { lastAt, since } = this.loudness;
    if (this.falseAlarms >= MOST_FALSE_ALARMS) return false;
    if (this.loudness.isFarAway(this.loudness.loudest)) return false;
    if (this.loudness.runningMs(now) >= CUTTING_IN_MS) {
      // 말이라면 새 글이 왔을 때가 지났으니 소음이에요.
      return now - Math.max(since, this.turn.changedAt) < UNRELATED_MS;
    }
    const hasAllWords = this.turn.heardAt - lastAt >= TEXT_LAG_MS || now - lastAt >= TEXT_DUE_MS;
    return this.speaker.isHolding && !hasAllWords;
  }

  private finishTalking(talking: Talking, now: number): void {
    const { turn, reply } = talking;
    if (reply.error) this.rememberCutShort(talking, this.speaker.heardMs(now));
    else this.said.push(...turn.said(), { who: "friend", text: reply.text });
    if (now - this.turn.changedAt > OVERLAPPED_ANSWER_MS) this.turn.passOver();
    this.talking = null;
    this.floorOpenAt = now;
    this.isLeaving = reply.hangsUp;
    if (reply.text !== this.options.whenLost) this.isLost = false;
    this.patience = Math.max(1, this.patience * LESS_PATIENCE);
    this.tell({ type: "finished", text: reply.text });
  }

  /** 하던 말을 멈추고 사용자의 말을 들어요. */
  private giveWay(talking: Talking, now: number): void {
    const { turn, reply } = talking;
    const by = this.turn.text;
    const overlapMs = this.speaker.isHolding ? CUTTING_IN_MS : now - this.loudness.since;
    const heardMs = this.speaker.stop(now);
    const asOneTurn = heardMs - Math.min(overlapMs, UNRELATED_MS) < REACTION_MS;
    reply.abandon();
    this.talking = null;
    this.tell({ type: "gave way", heard: reply.textHeardBy(heardMs), heardMs, by, asOneTurn });
    if (!asOneTurn) {
      this.rememberCutShort(talking, heardMs);
      return;
    }
    if (turn.hasWords) this.patience = Math.min(MOST_PATIENCE, this.patience * MORE_PATIENCE);
    this.turn = turn.continuedBy(this.turn);
  }

  /** 다 하지 못한 말은 상대가 들은 데까지만 기억해요. 줄표에서 끊겼으면 줄표가 겹치지 않게 해요. */
  private rememberCutShort({ turn, reply }: Talking, heardMs: number): void {
    const heard = reply.textHeardBy(heardMs).replace(/\s*[—–-]+$/u, "");
    this.said.push(...turn.said());
    if (heard) this.said.push({ who: "friend", text: `${heard}—` });
  }

  private tell(moment: Moment): void {
    this.options.onMoment?.(moment);
  }
}
