import { setTimeout as later } from "node:timers/promises";
import type { Database } from "../database/database.ts";
import { type Friend, friendsWithPhones } from "../group/friends.ts";
import type { Group } from "../group/groups.ts";
import { changePerson, type Person, personWithPhone } from "../group/people.ts";
import { weave } from "../learning/woven.ts";
import { Refusal } from "../refusal.ts";
import type { Clerk } from "../review/clerk.ts";
import { reviewCall } from "../review/review.ts";
import { whyNotCall } from "./allowance.ts";
import {
  addCall,
  type Call,
  type CallChanges,
  cancelDue,
  changeCall,
  claim,
  dueCalls,
  endLostCalls,
  keepAlive,
  type Status,
  unreviewedCalls,
} from "./calls.ts";
import { peopleOn } from "./people.ts";
import type { Dialed, Phone, Ringing, TurnOnPhone } from "./phone.ts";
import { type Prepared, prepare } from "./prepare.ts";
import { type Senses, type StopReason, type Talked, talk, warmUp } from "./talk.ts";

export interface SwitchboardParts {
  db: Database;
  clerk: Clerk;
  turnOnPhone: TurnOnPhone;
  sensesFor: (friend: Friend) => Senses;
}

export interface CallRequest {
  friend: Friend;
  person: Person;
  reason: string;
  /** 이번 통화에 섞을 표현의 id. 비어 있으면 알아서 골라요. */
  expressionIds?: string[];
}

interface Ongoing {
  /** 까닭으로는 StopReason을 줘요. */
  stop: AbortController;
  pickedUpAt?: Date;
}

type Connect = (prepared: Prepared) => Promise<Dialed>;

/** 예약한 전화를 걸 때가 됐는지 이 간격으로 봐요. */
const TICK_MS = 15_000;
/** 서버가 꺼져 있었거나 통화 중이어서 이만큼 늦었으면, 뜬금없는 때에 걸지 않고 취소해요. */
const LATE_MS = 30 * 60_000;
/** 전화를 걸기 전에는 목소리를 넉넉히 기다리지만, 걸려 온 전화는 11초 안에 받아야 해요. */
const READY_TO_DIAL_MS = 20_000;
const READY_TO_ANSWER_MS = 7000;
/** 끝난 통화의 기록은 다시 만들 수 없어서, 데이터베이스가 안 되면 이만큼씩 기다렸다가 다시 남겨요. */
const RECORD_AGAIN_MS = [1000, 2000, 5000, 15_000, 30_000, 60_000];
/** 되짚다 실패하면 이만큼 뒤에 다시 하고, 또 실패할 때마다 두 배로 기다려요. */
const REVIEW_AGAIN_MS = 10 * 60_000;

/** 친구들의 전화를 걸고 받아요. 예약한 때가 되면 걸고, 통화가 끝나면 되짚어요. */
export class Switchboard {
  private readonly parts: SwitchboardParts;
  /** 번호마다 켜 둔 전화기 */
  private readonly phones = new Map<string, Phone>();
  /** 이 서버가 하고 있는 통화 */
  private readonly ongoing = new Map<string, Ongoing>();
  /** 되짚고 있는 통화 */
  private readonly reviewing = new Set<string>();
  /** 되짚다 실패한 통화와, 언제 다시 되짚을지 */
  private readonly reviewAgain = new Map<string, { at: number; waitMs: number }>();
  /** 끝날 때까지 서버를 끄지 말아야 하는 일 */
  private readonly work = new Set<Promise<void>>();
  private ticking: NodeJS.Timeout | undefined;
  private isClosing = false;

  constructor(parts: SwitchboardParts) {
    this.parts = parts;
  }

  async open(): Promise<void> {
    await this.refreshPhones();
    this.ticking = setInterval(() => this.keep(this.tick()), TICK_MS).unref();
  }

  /**
   * 새 전화는 그만 받고, 하고 있는 통화와 되짚기가 끝나기를 기다려요. 아직 받지 않은 전화는 끊어요. 연결을
   * 닫은 뒤에 받으면 아무 말도 들리지 않아요.
   */
  async close(): Promise<void> {
    this.isClosing = true;
    for (const { stop, pickedUpAt } of this.ongoing.values()) {
      if (!pickedUpAt) stop.abort("server stopped" satisfies StopReason);
    }
    for (const phone of this.phones.values()) phone.close();
    while (this.work.size > 0) await Promise.all(this.work);
    // 끊어 달라는 부탁이 나가기 전에 서버가 꺼지면 전화가 계속 울려요.
    await Promise.all([...this.phones.values()].map((phone) => phone.settled()));
    clearInterval(this.ticking);
  }

  /** 친구의 번호가 바뀌면 불러요. 새 번호의 전화기를 켜고 안 쓰는 번호는 꺼요. */
  async refreshPhones(): Promise<void> {
    const numbers = new Set((await friendsWithPhones(this.parts.db)).map(({ phone }) => phone));
    for (const [number, phone] of this.phones) {
      if (numbers.has(number)) continue;
      phone.close();
      this.phones.delete(number);
    }
    for (const number of numbers) {
      if (this.phones.has(number)) continue;
      const onRing = (ringing: Ringing) => this.keep(this.pickUp(number, ringing));
      this.phones.set(number, this.parts.turnOnPhone(number, onRing));
    }
  }

  /** 지금 걸어요. 통화가 끝나기를 기다리지 않고 돌려줘요. */
  async callNow(group: Group, request: CallRequest): Promise<Call> {
    const { db } = this.parts;
    const { friend, person, reason, expressionIds } = request;
    const refusal = this.whyNoPhone(friend) ?? (await whyNotCall(db, group, person));
    if (refusal) throw refusal;
    const call = await db.transaction(async (db) => {
      const added = await addCall(db, {
        friendId: friend.id,
        personId: person.id,
        direction: "to person",
        status: "ringing",
        reason,
      });
      if (expressionIds) await weave(db, added.id, expressionIds);
      return added;
    });
    this.keep(this.dial(call));
    return call;
  }

  /** 하고 있는 통화를 끊어요. 이 서버에서 하는 통화가 아니면 false예요. */
  hangUp(callId: string): boolean {
    const ongoing = this.ongoing.get(callId);
    ongoing?.stop.abort("host hung up" satisfies StopReason);
    return ongoing !== undefined;
  }

  /** 예약한 때가 된 전화를 걸고, 되짚지 못한 통화를 되짚고, 하고 있는 통화가 살아 있다고 적어 둬요. */
  async tick(now = new Date()): Promise<void> {
    const { db } = this.parts;
    await keepAlive(db, [...this.ongoing.keys()]);
    await endLostCalls(db);
    if (this.isClosing) return;
    for (const call of await dueCalls(db, now)) {
      // 한 통화에 문제가 있어도 나머지는 제때 걸어요.
      await this.placePlanned(call, now).catch((error) =>
        console.error(`예약한 전화 ${call.id}를 걸지 못했어요:`, error),
      );
    }
    for (const { id } of await unreviewedCalls(db)) this.keep(this.review(id, now));
  }

  private async placePlanned(call: Call, now: Date): Promise<void> {
    const { db } = this.parts;
    const { group, friend, person } = await peopleOn(db, call);
    const isLate = now.getTime() - (call.plannedFor?.getTime() ?? 0) > LATE_MS;
    const refusal = isLate
      ? new Refusal("제때 걸지 못했어요.", "다시 예약해 주세요.")
      : (this.whyNoPhone(friend) ?? (await whyNotCall(db, group, person, now)));
    if (refusal) {
      await cancelDue(db, call.id, refusal.message, now);
      return;
    }
    // 연결이 끊긴 동안 걸면 상대가 받아도 몰라요. 예약한 채로 두고 다음에 다시 걸어 봐요.
    if (!this.phones.get(friend.phone ?? "")?.isConnected) return;
    try {
      const claimed = await claim(db, call.id, now);
      if (claimed) this.keep(this.dial(claimed));
    } catch (error) {
      // 통화 중이면 예약한 채로 두고 다음에 다시 걸어 봐요.
      if (!(error instanceof Refusal)) throw error;
    }
  }

  private whyNoPhone({ name, phone }: Friend): Refusal | undefined {
    if (phone && this.phones.has(phone)) return undefined;
    return new Refusal(
      `${name}의 전화번호가 아직 없어요.`,
      "전화 사업자에게서 받은 번호를 change_friend로 넣어 주세요.",
    );
  }

  private dial(call: Call): Promise<void> {
    return this.carryOut(call, ({ friend, person }) => {
      const phone = this.phones.get(friend.phone ?? "");
      if (!phone) throw new Error("그새 친구의 번호가 없어졌어요.");
      return phone.dial(person.phone, { isRecorded: person.isRecorded });
    });
  }

  private async pickUp(number: string, ringing: Ringing): Promise<void> {
    const { db } = this.parts;
    let declineBecause: "busy" | "stranger" | undefined = "busy";
    try {
      const friend = (await friendsWithPhones(db)).find(({ phone }) => phone === number);
      const person =
        friend && ringing.from && (await personWithPhone(db, friend.groupId, ringing.from));
      if (!friend || !person) {
        declineBecause = "stranger";
        return;
      }
      const call = await addCall(db, {
        friendId: friend.id,
        personId: person.id,
        direction: "to friend",
        status: "ringing",
      });
      // 목소리를 준비하는 사이에 끊었으면, 바로 다시 걸었을 때 통화 중이 아니게 얼른 끝내요.
      ringing.onGiveUp(() => {
        declineBecause = undefined;
        this.ongoing.get(call.id)?.stop.abort("no answer" satisfies StopReason);
      });
      await this.carryOut(call, async () => {
        declineBecause = undefined;
        return { id: ringing.id, line: ringing.accept() };
      });
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
    } finally {
      if (declineBecause) ringing.decline(declineBecause);
    }
  }

  /** 통화 한 번을 준비부터 기록까지 맡아요. 목소리가 준비된 뒤에 connect로 전화를 이어요. */
  private async carryOut(call: Call, connect: Connect): Promise<void> {
    const ongoing: Ongoing = { stop: new AbortController() };
    if (this.isClosing) ongoing.stop.abort("server stopped" satisfies StopReason);
    this.ongoing.set(call.id, ongoing);
    try {
      const outcome = await this.hold(call, ongoing, connect);
      const ended = await this.record(call.id, outcome);
      if (ended?.status === "finished") this.keep(this.review(ended.id));
    } finally {
      this.ongoing.delete(call.id);
    }
  }

  /** 끊을 때까지 통화하고, 기록에 남길 것을 돌려줘요. */
  private async hold(call: Call, ongoing: Ongoing, connect: Connect): Promise<CallChanges> {
    const { db, sensesFor } = this.parts;
    const { signal } = ongoing.stop;
    let noted: Promise<unknown> = Promise.resolve();
    // 전화가 이어지자마자 들어야 해서 기다리지 않아요. 여기서 놓친 것은 통화가 끝날 때 다시 남겨요.
    const note = (changes: CallChanges) => {
      noted = noted
        .then(() => changeCall(db, call.id, changes))
        .catch((error) => console.error(`통화 ${call.id}를 기록하지 못했어요:`, error));
    };
    let senses: Senses | undefined;
    let dialed: Dialed | undefined;
    try {
      const prepared = await prepare(db, call);
      senses = sensesFor(prepared.friend);
      const isCallingUs = call.direction === "to friend";
      const readyWithinMs = isCallingUs ? READY_TO_ANSWER_MS : READY_TO_DIAL_MS;
      const isReady = await warmUp(senses.voice, readyWithinMs, signal);
      // 걸려 온 전화는 목소리가 늦어도 받아요. 받지 않으면 통화 중이라는 소리가 들려요.
      if (!isReady && !isCallingUs) throw new Error("친구의 목소리가 나오지 않아요.");
      dialed = await connect(prepared);
      note({ providerCallId: dialed.id });
      const { said, because, gapsMs, talkSpeed } = await talk(dialed.line, senses, {
        friend: prepared.friend.name,
        briefing: prepared.briefing,
        others: prepared.others.map(({ person }) => person),
        phrases: prepared.phrases,
        enoughWords: prepared.enoughWords,
        caller: isCallingUs ? "user" : "friend",
        minutes: prepared.group.callMinutes,
        talkSpeed: prepared.person.talkSpeed,
        onPickUp: () => {
          ongoing.pickedUpAt = new Date();
          note({ status: "talking", pickedUpAt: ongoing.pickedUpAt });
        },
        signal,
      });
      const endedAt = new Date();
      if (talkSpeed !== prepared.person.talkSpeed) {
        // 빠르기를 못 남겼다고 통화 기록까지 잃으면 안 돼요.
        await changePerson(db, prepared.person, { talkSpeed }).catch((error) =>
          console.error("바꾼 빠르기를 남기지 못했어요:", error),
        );
      }
      const status = statusAfter(because, ongoing.pickedUpAt !== undefined, said);
      const pace = gapsMs.length > 0 ? ` 말을 마치고 답까지 보통 ${middle(gapsMs)}ms.` : "";
      console.log(`통화 ${call.id}: ${status}, ${because}.${pace}`);
      return {
        status,
        providerCallId: dialed.id,
        pickedUpAt: ongoing.pickedUpAt ?? null,
        endedAt,
        endedBecause: because,
        transcript: said,
      };
    } catch (error) {
      dialed?.line.hangUp();
      // 서버를 끄느라 걸지 못한 예약은 다음 서버가 걸어요.
      if (signal.reason === "server stopped" && call.plannedFor && !dialed) {
        return { status: "planned", rangAt: null };
      }
      if (!signal.aborted) console.error(`통화 ${call.id}를 잇지 못했어요:`, error);
      const message = error instanceof Error ? error.message : String(error);
      const because = signal.aborted ? signal.reason : message;
      return { status: statusAfter(because, false), endedAt: new Date(), endedBecause: because };
    } finally {
      senses?.close();
      await noted;
    }
  }

  private async record(callId: string, outcome: CallChanges): Promise<Call | undefined> {
    for (const waitMs of RECORD_AGAIN_MS) {
      try {
        return await changeCall(this.parts.db, callId, outcome);
      } catch (error) {
        console.error(`통화 ${callId}를 기록하지 못해서 다시 남겨 봐요:`, error);
        await later(waitMs);
      }
    }
    return changeCall(this.parts.db, callId, outcome);
  }

  private async review(callId: string, now = new Date()): Promise<void> {
    const { at = 0, waitMs = REVIEW_AGAIN_MS } = this.reviewAgain.get(callId) ?? {};
    if (this.reviewing.has(callId) || now.getTime() < at) return;
    this.reviewing.add(callId);
    try {
      await reviewCall(this.parts.db, this.parts.clerk, callId);
      this.reviewAgain.delete(callId);
    } catch (error) {
      console.error(`통화 ${callId}를 되짚지 못했어요:`, error);
      this.reviewAgain.set(callId, { at: now.getTime() + waitMs, waitMs: waitMs * 2 });
    } finally {
      this.reviewing.delete(callId);
    }
  }

  private keep(work: Promise<void>): void {
    const kept = work
      .catch((error) => console.error("통화를 처리하다 문제가 생겼어요:", error))
      .finally(() => this.work.delete(kept));
    this.work.add(kept);
  }
}

function statusAfter(because: string, hasPickedUp: boolean, said: Talked["said"] = []): Status {
  if (because === "no answer" || because === "voicemail") return "missed";
  // 주머니 속에서 받았거나 처음 듣는 음성사서함이에요. 통화한 것으로 치면 왜 걸었는지를 다음에 다시 꺼내지 못해요.
  if (because === "nobody answers" && !said.some(({ who }) => who === "user")) return "missed";
  if (hasPickedUp) return "finished";
  return because === "host hung up" ? "cancelled" : "failed";
}

function middle(numbers: number[]): number {
  return Math.round(numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)] ?? 0);
}
