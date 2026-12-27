import { z } from "zod";
import { minutesUsed } from "../calls/allowance.ts";
import { type Call, callsIn, hasTalked } from "../calls/calls.ts";
import { latest, newsOf, storiesFor } from "../friends/news.ts";
import { type Friend, friendsIn } from "../group/friends.ts";
import { daysAfter, localDate, localTime } from "../group/local-time.ts";
import { type Person, peopleIn } from "../group/people.ts";
import { levelHistory } from "../learning/level-clues.ts";
import { progressOf } from "../learning/progress.ts";
import { toAsk } from "../learning/quiz.ts";
import { confidantOf, type Memory, memoriesOf } from "../memory/memories.ts";
import { summarizing } from "./call-tools.ts";
import { LEVEL_UNKNOWN, levelLabel } from "./learning-tools.ts";
import { labelOf } from "./named.ts";
import { type Desk, type Tool, tool } from "./tool.ts";

const WEEK_MS = 7 * 86_400_000;
/** 이만큼 전까지의 일은 어떻게 됐는지 물어볼 만하고, 이만큼 안에 있을 일은 전화할 날을 잡을 때 봐요. */
const JUST_HAPPENED_DAYS = 4;
const COMING_UP_DAYS = 14;
const FRESH_NEWS_DAYS = 10;
/** 한 사람에게 한 주 동안 걸거나 예약한 전화는 이보다 훨씬 적어요. */
const MOST_CALLS = 100;

export const overviewTool: Tool = tool({
  name: "get_overview",
  description: `지금 상황을 한눈에 봐요. 누구에게 언제 왜 전화할지, 무엇을 피드백할지 정하기 전에 먼저 불러요.
- calls: 친구가 전화할 수 있는 시간대, 한 사람에게 하루에 거는 횟수, 이번 달에 건 시간이에요. minutes_this_month의 used가 limit에 닿으면 더 걸 수 없고, 사용자가 건 전화는 언제든 받아요.
- last_talked: 마지막으로 이야기한 통화. 그때 무엇을 피드백하고 물었는지는 get_call의 feedback에 있어요.
- talked_this_week: 지난 7일 동안 이야기한 횟수.
- not_reached_this_week: 지난 7일 동안 받지 않았거나, 받자마자 끊었거나, 한도나 쉬는 기간에 걸려서 걸지 못한 전화. 까닭은 ended_because에 있어요.
- happening: 친구가 기억하는 일 가운데 지난 ${JUST_HAPPENED_DAYS}일과 앞으로 ${COMING_UP_DAYS}일 안의 일. "면접 어떻게 됐어?"처럼 전화할 이유가 돼요. known_by에 있는 친구만 알아요. only_for가 붙은 일은 그 사람에게만 이야기하고, 그 사람과 통화할 때만 꺼내요.
- fresh_news: 친구에게 새로 생긴 일. not_told에 있는 사람에게 전화해서 들려줄 수 있어요.
- waiting_for_feedback: 통화가 끝났는데 아직 피드백하지 않은 통화. get_call로 보고 이야기해 준 뒤 record_feedback으로 남겨요.
- quiz_ready: 글로 떠올려 보게 할 표현 수. get_learning에서 봐요.
- news_until: 친구의 생활 이야기가 쓰여 있는 마지막 날. 2주보다 가까우면 write_news로 이어 써 주세요.`,
  input: z.object({}),
  effect: "reads",
  async run(_, desk) {
    const { db, group } = desk;
    const now = new Date();
    const today = localDate(now, group.timezone);
    const people = await peopleIn(db, group.id);
    const friends = await friendsIn(db, group.id);
    const used = await minutesUsed(db, group, now);
    return {
      now: `${localTime(now, group.timezone)} ${weekdayOf(today)}`,
      calls: {
        hours: `${group.callsFrom}~${group.callsUntil}`,
        per_person_a_day: group.callsPerDay,
        minutes_this_month: { used: Math.round(used), limit: group.monthlyMinutes },
      },
      people: await aboutPeople(desk, people, friends, now),
      friends: await Promise.all(friends.map((friend) => aboutFriend(desk, friend, people, today))),
    };
  },
});

async function aboutPeople(desk: Desk, people: Person[], friends: Friend[], now: Date) {
  const { db, group } = desk;
  const summary = await summarizing(desk);
  const today = localDate(now, group.timezone);
  const happening = await happeningTo(desk, people, friends, today);
  return Promise.all(
    people.map(async (person) => {
      const mine = await callsIn(db, group.id, { personId: person.id, most: MOST_CALLS });
      const finished = await callsIn(db, group.id, {
        personId: person.id,
        statuses: ["finished"],
        most: MOST_CALLS,
      });
      const talks = finished.filter(hasTalked);
      const [last] = talks;
      const isRecent = ({ rangAt, plannedFor }: Call) =>
        now.getTime() - ((rangAt ?? plannedFor)?.getTime() ?? 0) < WEEK_MS;
      // 거의 말하지 않고 끊은 통화는 되짚은 것이 비어 있어요.
      const waiting = finished.filter((call) => call.review?.summary && call.feedback === null);
      const { noCalls, hostNotes } = person;
      const isStillAhead = noCalls && (noCalls.until === null || noCalls.until >= today);
      return {
        person: labelOf(person),
        ...(hostNotes ? { host_notes: hostNotes } : {}),
        ...(isStillAhead ? { no_calls: noCalls } : {}),
        level: levelLabel(await levelHistory(db, person.id)).now ?? LEVEL_UNKNOWN,
        last_talked: last ? summary(last) : null,
        talked_this_week: talks.filter(isRecent).length,
        not_reached_this_week: mine
          .filter((call) => isRecent(call) && isUnreached(call))
          .map(summary),
        planned: mine.filter(({ status }) => status === "planned").map(summary),
        happening: happening
          .filter(({ about }) => about === person.id)
          .map(({ shown, knownBy }) => ({ ...shown, known_by: knownBy })),
        waiting_for_feedback: waiting.filter(isRecent).map(({ id }) => id),
        quiz_ready: toAsk(await progressOf(db, person), group.timezone, now).length,
      };
    }),
  );
}

/** 호스트가 취소한 것이 아닌데 이야기하지 못한 전화예요. */
function isUnreached(call: Call): boolean {
  const { status, endedBecause } = call;
  if (status === "finished") return !hasTalked(call);
  if (status === "cancelled") return !endedBecause?.startsWith("host");
  return status === "missed" || status === "failed";
}

/** 친구들이 기억하는 일 가운데, 얼마 전에 있었거나 곧 있을 일이에요. 두 친구가 똑같이 아는 일은 한 번만 적어요. */
async function happeningTo({ db }: Desk, people: Person[], friends: Friend[], today: string) {
  const [from, until] = [daysAfter(today, -JUST_HAPPENED_DAYS), daysAfter(today, COMING_UP_DAYS)];
  const show = (memory: Memory) => {
    const { what, happensOn, isPrivate } = memory;
    const confidant = people.find(({ id }) => id === confidantOf(memory));
    const secret = { only_for: confidant ? labelOf(confidant) : null };
    return { on: happensOn, what, ...(isPrivate ? secret : {}) };
  };
  type Happening = { about: string | null; shown: ReturnType<typeof show>; knownBy: string[] };
  const found = new Map<string, Happening>();
  for (const friend of friends) {
    for (const memory of await memoriesOf(db, friend.id)) {
      const { about, happensOn, isOver } = memory;
      if (isOver || !happensOn || happensOn < from || happensOn > until) continue;
      const shown = show(memory);
      const same = JSON.stringify([about, shown]);
      const { knownBy } = found.get(same) ?? { knownBy: [] };
      found.set(same, { about, shown, knownBy: [...knownBy, friend.name] });
    }
  }
  return [...found.values()];
}

async function aboutFriend({ db }: Desk, friend: Friend, people: Person[], today: string) {
  const fresh = new Map<string, { topic: string; since: string; not_told: string[] }>();
  for (const person of people) {
    for (const story of await storiesFor(db, friend.id, person.id, today)) {
      const part = latest(story);
      if (!part || part.isTold || part.since < daysAfter(today, -FRESH_NEWS_DAYS)) continue;
      const { topic, since } = part;
      const { not_told } = fresh.get(part.id) ?? { not_told: [] };
      fresh.set(part.id, { topic, since, not_told: [...not_told, labelOf(person)] });
    }
  }
  return {
    friend: friend.name,
    phone: friend.phone ?? "아직 번호가 없어서 전화할 수 없어요.",
    fresh_news: [...fresh.values()],
    news_until: (await newsOf(db, friend.id)).at(-1)?.since ?? null,
  };
}

function weekdayOf(date: string): string {
  return new Date(date).toLocaleDateString("ko-KR", { weekday: "long", timeZone: "UTC" });
}
