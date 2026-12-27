import { z } from "zod";
import { whyNotAt, whyNotPlan } from "../calls/allowance.ts";
import {
  addCall,
  type Call,
  callIn,
  callsIn,
  changeCall,
  changePlanned,
  type Status,
} from "../calls/calls.ts";
import type { Friend } from "../group/friends.ts";
import { friendsIn } from "../group/friends.ts";
import { fromLocalTime, localTime } from "../group/local-time.ts";
import { type Person, peopleIn } from "../group/people.ts";
import { expressionsFor } from "../learning/expressions.ts";
import { plannedPhrases, weave } from "../learning/woven.ts";
import { memoriesOf } from "../memory/memories.ts";
import { transcriptOf } from "../memory/notes.ts";
import { Refusal } from "../refusal.ts";
import type { Phrase } from "../review/language.ts";
import { showing } from "./memory-tools.ts";
import {
  expression,
  expressionNamed,
  friend,
  friendNamed,
  labelOf,
  person,
  personNamed,
  whoCalled,
} from "./named.ts";
import { type Desk, type Tool, tool } from "./tool.ts";

const callId = z.uuid().describe("통화 id. list_calls에 나와요.");
const at = z.string().describe("그룹의 시간대로 적은 때. 예: 2026-12-26T19:30");
const reason = z
  .string()
  .min(1)
  .describe(
    "친구가 왜 전화하는지 영어 한두 문장. 친구는 전화하는 날 이 글을 읽고 자기 말로 꺼내요. 친구다운 이유를 적고, next Thursday 대신 March 26처럼 날짜를 적어요. 예: You want to hear how Minjun's interview on March 26 went.",
  );
const expressions = z
  .array(expression)
  .max(3)
  .describe("이번 통화에 섞을 표현. 비워 두면 학습 기록을 보고 알아서 골라요.");
const MOST_PLANNED = 200;
const STATUSES = [
  "planned",
  "ringing",
  "talking",
  "finished",
  "missed",
  "cancelled",
  "failed",
] as const satisfies Status[];

export const callTools: Tool[] = [
  tool({
    name: "call_now",
    description:
      "친구가 지금 바로 사용자에게 전화를 걸어요. 실제 전화가 울려요. 통화가 끝나기를 기다리지 않고 돌아오니, 결과는 나중에 get_call로 봐요.",
    input: z.object({ friend, person, reason, expressions: expressions.optional() }),
    effect: "rings a phone",
    async run({ friend, person, reason, expressions = [] }, desk) {
      const who = await personNamed(desk, person);
      const call = await desk.switchboard.callNow(desk.group, {
        friend: await friendNamed(desk, friend),
        person: who,
        reason,
        expressionIds: await idsOf(desk, who, expressions),
      });
      return (await summarizing(desk))(call);
    },
  }),
  tool({
    name: "plan_call",
    description:
      "친구가 정한 때에 사용자에게 전화를 걸게 해요. 그때가 되면 저절로 걸려요. 쉬는 기간이거나 그룹이 정한 시간대, 하루 횟수, 한 달 한도를 벗어나면 이유를 알려 주고 예약하지 않아요.",
    input: z.object({ friend, person, at, reason, expressions: expressions.optional() }),
    effect: "rings a phone",
    async run({ friend, person, at, reason, expressions = [] }, desk) {
      const { db, group } = desk;
      const found = await friendNamed(desk, friend);
      const who = await personNamed(desk, person);
      const expressionIds = await idsOf(desk, who, expressions);
      const plannedFor = fromLocalTime(at, group.timezone);
      const refusal = await whyNotPlan(db, group, who, plannedFor);
      if (refusal) throw refusal;
      const call = await db.transaction(async (db) => {
        const added = await addCall(db, {
          friendId: found.id,
          personId: who.id,
          direction: "to person",
          status: "planned",
          plannedFor,
          reason,
        });
        await weave(db, added.id, expressionIds);
        return added;
      });
      return (await summarizing(desk))(call);
    },
  }),
  tool({
    name: "change_planned_call",
    description: "아직 걸지 않은 예약 전화의 때, 이유, 섞을 표현을 바꿔요. 바꿀 것만 적어요.",
    input: z.object({
      call: callId,
      at: at.optional(),
      reason: reason.optional(),
      expressions: expressions.optional(),
    }),
    effect: "writes",
    async run({ call: id, at, reason, expressions }, desk) {
      const { db, group } = desk;
      const call = await callNamed(desk, id);
      const notPlanned = new Refusal(
        "이미 걸었거나 취소한 전화예요.",
        "plan_call로 새로 예약해 주세요.",
      );
      if (call.status !== "planned") throw notPlanned;
      const who = await personOn(desk, call);
      const plannedFor = at === undefined ? undefined : fromLocalTime(at, group.timezone);
      const refusal =
        plannedFor && (await whyNotPlan(db, group, who, plannedFor, { moving: call.id }));
      if (refusal) throw refusal;
      const expressionIds = expressions && (await idsOf(desk, who, expressions));
      const changed = await db.transaction(async (db) => {
        const moved = await changePlanned(db, call.id, { plannedFor, reason });
        if (moved && expressionIds) await weave(db, call.id, expressionIds);
        return moved;
      });
      if (!changed) throw notPlanned;
      return (await summarizing(desk))(changed);
    },
  }),
  tool({
    name: "cancel_call",
    description: "예약한 전화를 취소하거나, 지금 하고 있는 통화를 끊어요.",
    input: z.object({ call: callId }),
    effect: "writes",
    async run({ call: id }, desk) {
      const cancelled = await changePlanned(desk.db, (await callNamed(desk, id)).id, {
        status: "cancelled",
        endedBecause: "host cancelled",
      });
      if (cancelled) return (await summarizing(desk))(cancelled);
      if (desk.switchboard.hangUp(id)) return "통화를 끊었어요.";
      const { status } = await callNamed(desk, id);
      if (status === "ringing" || status === "talking") {
        throw new Refusal(
          "이 서버가 맡은 통화가 아니라서 끊지 못했어요. 서버를 새로 올리면 하던 통화는 예전 서버가 마저 해요.",
          "사용자가 직접 끊어도 돼요. 결과는 조금 뒤에 get_call로 봐 주세요.",
        );
      }
      throw new Refusal("이미 끝난 전화예요.", "결과는 get_call로 볼 수 있어요.");
    },
  }),
  tool({
    name: "list_calls",
    description:
      "예약한 전화와 지난 통화를 최근 것부터 봐요. missed는 받지 않은 전화예요. 다시 걸지는 호스트가 정해요. planned_expressions가 비어 있으면 전화할 때 학습 기록을 보고 알아서 골라요.",
    input: z.object({
      person: person.optional(),
      friend: friend.optional(),
      status: z.enum(STATUSES).optional(),
      limit: z.int().min(1).max(100).describe("기본은 20개").optional(),
    }),
    effect: "reads",
    async run({ person, friend, status, limit }, desk) {
      const calls = await callsIn(desk.db, desk.group.id, {
        personId: person === undefined ? undefined : (await personNamed(desk, person)).id,
        friendId: friend === undefined ? undefined : (await friendNamed(desk, friend)).id,
        statuses: status && [status],
        most: limit,
      });
      return calls.map(await summarizing(desk));
    },
  }),
  tool({
    name: "get_call",
    description:
      "통화 하나를 자세히 봐요. 오간 말과 되짚어 본 것이 나와요. review의 stuck은 하고 싶었는데 막힌 말, missed는 못 알아들은 말, better는 더 자연스럽게 말하는 법이에요. 되짚기는 통화가 끝나고 1분쯤 걸려요. friend_remembered에서 only_for가 붙은 일은 그 사람에게만 이야기해요. 피드백할 때는 사용자가 실제로 한 말을 인용해서 한두 가지만 짧게 이야기하고, record_feedback으로 남겨요.",
    input: z.object({
      call: callId,
      include_briefing: z
        .boolean()
        .describe("통화 때 친구 모델에 준 글도 함께 봐요. 친구가 이상하게 굴었을 때 원인을 찾아요.")
        .optional(),
    }),
    effect: "reads",
    async run({ call: id, include_briefing }, desk) {
      const { db } = desk;
      const call = await callNamed(desk, id);
      const who = await personOn(desk, call);
      const friend = await friendOn(desk, call);
      const notes = (await memoriesOf(db, friend.id)).filter((one) => one.callId === call.id);
      return {
        ...(await summarizing(desk))(call),
        transcript: transcriptOf(call.transcript ?? [], friend.name, who.goesBy),
        review: call.review && {
          summary: call.review.summary,
          talk: call.review.talk,
          stuck: call.review.stuck.map(phraseFor),
          missed: call.review.missed.map(phraseFor),
          better: call.review.better,
          expressions_heard: call.review.heard,
          expressions_used: call.review.used,
        },
        friend_remembered: notes.map(await showing(desk, friend)),
        feedback: call.feedback,
        ...(include_briefing ? { briefing: call.briefing } : {}),
      };
    },
  }),
  tool({
    name: "record_feedback",
    description:
      "이 통화를 두고 사용자에게 해 준 피드백을 남겨요. 남기면 get_overview의 waiting_for_feedback에서 빠져서 같은 이야기를 두 번 하지 않아요. 물어만 보고 답을 기다릴 때도 무엇을 물었는지 남겨요. 다시 남기면 새 글로 바뀌어요. 할 말이 없어서 넘어간 통화도 그렇게 적어요.",
    input: z.object({
      call: callId,
      feedback: z.string().min(1).describe("해 준 이야기를 한두 문장으로. 호스트만 봐요."),
    }),
    effect: "writes",
    async run({ call: id, feedback }, desk) {
      const call = await callNamed(desk, id);
      await changeCall(desk.db, call.id, { feedback });
      return "남겼어요.";
    },
  }),
];

/** 통화를 호스트가 읽기 좋게 줄여요. 이름과 표현은 한 번만 찾아 두고 여러 통화에 써요. */
export async function summarizing({ db, group }: Desk) {
  const people = new Map((await peopleIn(db, group.id)).map((one) => [one.id, labelOf(one)]));
  const friends = new Map((await friendsIn(db, group.id)).map(({ id, name }) => [id, name]));
  const phrases = await plannedPhrases(db, group.id);
  const time = (at: Date | null) => at && localTime(at, group.timezone);
  return (call: Call) => ({
    call: call.id,
    friend: friends.get(call.friendId),
    person: people.get(call.personId),
    called_by: whoCalled(call),
    status: call.status,
    at: time(call.rangAt ?? call.plannedFor),
    ...(call.reason ? { reason: call.reason } : {}),
    ...(call.status === "planned" ? { planned_expressions: phrases.get(call.id) ?? [] } : {}),
    ...(call.pickedUpAt && call.endedAt
      ? { minutes: minutesBetween(call.pickedUpAt, call.endedAt) }
      : {}),
    ...(call.endedBecause ? { ended_because: call.endedBecause } : {}),
  });
}

/** 설정을 바꾼 뒤에, 이대로 두면 때가 되어도 걸지 않을 예약이에요. */
export async function willNotRing(desk: Desk, personId?: string) {
  const { db, group } = desk;
  const people = await peopleIn(db, group.id);
  const statuses: Status[] = ["planned"];
  const planned = await callsIn(db, group.id, { personId, statuses, most: MOST_PLANNED });
  const blocked = planned.filter((call) => {
    const person = people.find(({ id }) => id === call.personId);
    return person && call.plannedFor && whyNotAt(group, person, call.plannedFor);
  });
  return blocked.length > 0 ? { will_not_ring: blocked.map(await summarizing(desk)) } : {};
}

function phraseFor({ quote, say, meaning, example }: Phrase) {
  return { quote, say, meaning, example };
}

export function minutesBetween(from: Date, to: Date): number {
  return Math.round((to.getTime() - from.getTime()) / 6000) / 10;
}

async function callNamed({ db, group }: Desk, id: string): Promise<Call> {
  const call = await callIn(db, group.id, id);
  if (call) return call;
  throw new Refusal("그런 통화가 없어요.", "list_calls에 나온 id를 적어 주세요.");
}

async function personOn({ db, group }: Desk, { personId }: Call): Promise<Person> {
  return (await peopleIn(db, group.id)).find(({ id }) => id === personId) as Person;
}

async function friendOn({ db, group }: Desk, { friendId }: Call): Promise<Friend> {
  return (await friendsIn(db, group.id)).find(({ id }) => id === friendId) as Friend;
}

async function idsOf({ db }: Desk, person: Person, says: string[]): Promise<string[]> {
  if (says.length === 0) return [];
  const known = await expressionsFor(db, person);
  return says.map((say) => expressionNamed(known, say).id);
}
