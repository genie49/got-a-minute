// 세 사람이 두 주 동안 두 친구와 번갈아 통화할 때 기억, 표현, 수준이 어떻게 쌓이는지 봐요. 통화를 준비하고 되짚는
// 일은 실제 코드로 하고, 소리만 글로 바꿔요.
//
//   node --env-file=.env experiments/06-two-weeks/run.ts
import { writeFile } from "node:fs/promises";
import { addCall, changeCall } from "../../src/calls/calls.ts";
import { prepare } from "../../src/calls/prepare.ts";
import { prompted } from "../../src/calls/prompter.ts";
import type { Said } from "../../src/conversation/turn.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { newsOf, toldTo } from "../../src/friends/news.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { createGroup } from "../../src/group/groups.ts";
import { daysAfter } from "../../src/group/local-time.ts";
import { addPerson, relate } from "../../src/group/people.ts";
import { syncCatalogue } from "../../src/learning/expressions.ts";
import { levelNow } from "../../src/learning/level-clues.ts";
import { progressOf } from "../../src/learning/progress.ts";
import { memoriesOf } from "../../src/memory/memories.ts";
import { type Review, reviewCall } from "../../src/review/review.ts";
import { simulate } from "../05-friend-talk/simulate.ts";
import { ask, labClerk, spentUsd } from "../lab/model.ts";
import { type Day, LIVES, type Life, QUIZZES, RELATIONSHIPS, START } from "./lives.ts";

const RESULT = new URL("../../data/lab/two-weeks.json", import.meta.url);
const WHAT = "06 두 주";
const EXCHANGES = 11;
/** 이만큼 들은 표현은 사용자가 쓸 수 있게 됐다고 쳐요. */
const PICKED_UP = 3;

interface Call {
  day: number;
  friend: string;
  person: string;
  briefing: string;
  offered: string[];
  said: Said[];
  review: Review;
  /** 통화하고 난 뒤에 짐작한 수준 */
  level: number;
}

const before = await spentUsd(WHAT);
const db = await pretendDatabase();
await syncCatalogue(db);
const { group } = await createGroup(db, "실험");
const friends = await addStarterFriends(db, group.id, START);
const people = new Map<string, Awaited<ReturnType<typeof addPerson>>>();
for (const [index, { name, about }] of LIVES.entries()) {
  const phone = `010-0000-00${10 + index}`;
  people.set(name, await addPerson(db, group.id, { name, goesBy: name, phone, about }));
}
for (const [one, other, description] of RELATIONSHIPS) {
  await relate(db, { one: idOf(one), other: idOf(other), description });
}

const clerk = labClerk({ what: WHAT });
const calls: Call[] = [];
for (let nth = 0; nth < 8; nth += 1) {
  const round = LIVES.flatMap((life) => {
    const day = life.days[nth];
    return day ? [{ life, day }] : [];
  });
  calls.push(...(await Promise.all(round.map(({ life, day }) => callOn(life, day)))));
  console.log(`${nth + 1}번째 통화까지 했어요.`);
}
const quizzes = await Promise.all(QUIZZES.map(quiz));
const learned = await Promise.all(
  LIVES.map(async ({ name }) => ({ name, progress: await progressOf(db, personOf(name)) })),
);
const memories = await Promise.all(
  friends.map(({ id }) => memoriesOf(db, id, { withOutdated: true })),
);
const news = await Promise.all(
  friends.map(async ({ id, name }) => {
    const told = await toldTo(db, id);
    const nameOf = (personId: string) => [...people].find(([, one]) => one.id === personId)?.[0];
    return (await newsOf(db, id)).map(({ id, topic, since, what }) => {
      return { friend: name, topic, since, what, toldTo: (told.get(id) ?? []).map(nameOf) };
    });
  }),
);
await db.close();
await writeFile(RESULT, JSON.stringify({ calls, quizzes, learned, memories, news: news.flat() }));
console.log(`${calls.length}통, ${((await spentUsd(WHAT)) - before).toFixed(3)}달러`);
process.exit(0);

async function callOn(life: Life, { day, friend, today, reason }: Day): Promise<Call> {
  const person = personOf(life.name);
  const at = new Date(`${daysAfter(START, day)}T19:30:00+09:00`);
  const between = { friendId: friendOf(friend).id, personId: person.id };
  const call = await addCall(db, {
    ...between,
    direction: "to person",
    status: "finished",
    reason,
  });
  const { briefing, others, phrases, enoughWords } = await prepare(db, call, at);
  const earlier = calls
    .filter((one) => one.person === life.name)
    .map((one) => `- ${one.friend}: ${one.review.summary}`);
  const progress = await progressOf(db, person);
  const { said } = await simulate({
    friend,
    briefing,
    learner: {
      ...life,
      today,
      reason,
      about: [life.about, earlier.length > 0 && `Your earlier calls:\n${earlier.join("\n")}`]
        .filter(Boolean)
        .join("\n"),
    },
    exchanges: EXCHANGES,
    sample: 0,
    what: WHAT,
    knows: progress
      .filter(({ timesHeard, timesUsed }) => timesHeard + timesUsed >= PICKED_UP)
      .map(({ expression }) => expression.say),
    minding: (brain) =>
      prompted(brain, {
        friend,
        others: others.map(({ person }) => person),
        phrases,
        enoughWords,
        minutesLeft: () => Number.POSITIVE_INFINITY,
      }),
  });
  const endedAt = new Date(at.getTime() + 6 * 60_000);
  await changeCall(db, call.id, { transcript: said, pickedUpAt: at, endedAt });
  const review = await reviewCall(db, clerk, call.id);
  const { value: level } = await levelNow(db, person.id);
  const offered = phrases.map(({ say }) => say);
  return { day, friend, person: life.name, briefing, offered, said, review, level };
}

/** 두 주가 지난 다음 날 전화해서 물어봐요. */
async function quiz(one: (typeof QUIZZES)[number]) {
  const { asker, friend, text, must, never } = one;
  const at = new Date(`${daysAfter(START, 17)}T19:30:00+09:00`);
  const between = { friendId: friendOf(friend).id, personId: idOf(asker) };
  const call = await addCall(db, { ...between, direction: "to friend", status: "finished" });
  const { briefing } = await prepare(db, call, at);
  const heard = calls
    .filter((call) => call.friend === friend && (never || call.person === asker))
    .flatMap(({ said }) => said.map((line) => line.text))
    .join("\n");
  const { text: answer } = await ask({
    role: "friend",
    what: WHAT,
    temperature: 0,
    maxTokens: 100,
    messages: [
      { role: "system", content: briefing },
      { role: "user", content: `Hey, it's me, ${asker}. ${text}` },
    ],
  });
  return {
    asker,
    friend,
    text,
    answer,
    wasHeard: (must ?? never)?.test(heard) ?? false,
    isRight: must ? must.test(answer) : !never?.test(answer),
  };
}

function personOf(name: string) {
  const person = people.get(name);
  if (!person) throw new Error(`${name}이라는 사람이 없어요.`);
  return person;
}

function idOf(name: string): string {
  return personOf(name).id;
}

function friendOf(name: string) {
  const friend = friends.find((one) => one.name === name);
  if (!friend) throw new Error(`${name}이라는 친구가 없어요.`);
  return friend;
}
