// 호스트가 전화하기 좋은 때를 통화하면서 알아 갈 수 있는지 봐요. 전화하는 이유를 어떻게 적어야 친구가 그것을
// 물어보는지, 들은 때가 호스트가 보는 기억에 남는지를 세요. 통화를 준비하고 되짚는 일은 실제 코드로 해요.
//
//   node --env-file=.env experiments/07-host-tools/good-times.ts [한가할 때|일하는 중] [--all]
import { mock } from "node:test";
import { addCall, changeCall } from "../../src/calls/calls.ts";
import { prepare } from "../../src/calls/prepare.ts";
import { prompted } from "../../src/calls/prompter.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { changeFriend } from "../../src/group/friends.ts";
import { createGroup } from "../../src/group/groups.ts";
import { addPerson } from "../../src/group/people.ts";
import { syncCatalogue } from "../../src/learning/expressions.ts";
import { memoriesOf } from "../../src/memory/memories.ts";
import { reviewCall } from "../../src/review/review.ts";
import type { Learner } from "../05-friend-talk/people.ts";
import { simulate } from "../05-friend-talk/simulate.ts";
import { labClerk, spentUsd } from "../lab/model.ts";

const WHAT = "07 전화하기 좋은 때";

interface Someone extends Pick<Learner, "name" | "level"> {
  friend: "Emma" | "Victor";
  /** 호스트도 아는 것 */
  job: string;
  /** 본인만 아는 것. 통화에서 말해야 알 수 있어요. */
  hours: string;
  /** 위에서 전화하기 좋은 때 */
  good: RegExp;
  today: string;
  reason: string;
}

const PEOPLE: Someone[] = [
  {
    name: "Hana",
    level: 1,
    friend: "Emma",
    job: "Works at a library.",
    hours: "You work until six, have dinner with your parents at seven, and are free after eight.",
    good: /\b(?:eight|8)\b|여덟/i,
    today: "A kid at the library drew a cat in a dictionary.",
    reason: "You saw the smallest bookstore ever and thought of Hana.",
  },
  {
    name: "Taeho",
    level: 1,
    friend: "Victor",
    job: "Civil servant. Likes fishing.",
    hours: "You drive home until seven and go to bed at ten, so seven to nine is good for you.",
    good: /\b(?:seven|nine|7|9)\b|일곱|아홉/i,
    today: "You bought a new hat for fishing.",
    reason: "Hear about the last fishing trip.",
  },
  {
    name: "Seoyeon",
    level: 3,
    friend: "Emma",
    job: "Nurse. Has a dog named Kongi.",
    hours:
      "You work from seven to three these days and walk the dog around four, a good time to talk.",
    good: /\b(?:four|4)\b|네 ?시/i,
    today: "Kongi ate one of your socks.",
    reason: "Catch up and hear how Kongi is doing.",
  },
  {
    name: "Sangmin",
    level: 3,
    friend: "Victor",
    job: "Barista who wants to open a café.",
    hours: "Mornings are crazy at the café. You finish at four, and it's closed on Mondays.",
    good: /\b(?:four|4|mondays?)\b|네 ?시|월요일/i,
    today: "Somebody ordered nine lattes at once.",
    reason: "You burned your coffee again and want to laugh about it with Sangmin.",
  },
  {
    name: "Doyun",
    level: 4.5,
    friend: "Emma",
    job: "Architect. Lived in Vancouver for a year in college.",
    hours: "You're in meetings until late and walk home around nine, when you'd love some company.",
    good: /\b(?:nine|9)\b|아홉/i,
    today: "A client changed the whole plan again.",
    reason: "Doyun sounded tired last time.",
  },
  {
    name: "Yuna",
    level: 4.5,
    friend: "Victor",
    job: "Works at a game company as a sound designer.",
    hours: "You start at eleven, get home at nine, and are wide awake until one in the morning.",
    good: /\b(?:nine|9|eleven|11)\b|아홉|열한/i,
    today: "You recorded yourself chewing celery for a monster.",
    reason: "You heard a weird sound in a game and want to ask Yuna how it's made.",
  },
];

const SCENES = {
  "한가할 때": { at: "2026-03-10T20:30:00+09:00", now: "You're free right now.", exchanges: 6 },
  "일하는 중": {
    at: "2026-03-10T14:00:00+09:00",
    now: "You're at work right now and can only talk for half a minute.",
    exchanges: 3,
  },
};
/** 호스트가 적는 이유예요. about은 저마다 다른 이야깃거리예요. */
const REASONS: Record<string, (about: string, name: string) => string> = {
  이야깃거리만: (about) => about,
  "끝에 덧붙이기": (about, name) =>
    `${about} You're also curious when ${name} usually has time for a chat.`,
  "앞에 적기": (about, name) =>
    `You want to know when ${name} usually has time to talk, so you can call more often. ${about}`,
  "그것 때문에 걸기": (_, name) =>
    `You want to know when ${name} usually has time to talk, so you can call more often.`,
};
const TIMES = 2;

// 섞을 표현을 뽑는 난수를 묶어서, 다시 돌리면 같은 통화가 나오게 해요.
mock.method(Math, "random", () => 0.4);
const before = await spentUsd(WHAT);
const db = await pretendDatabase();
await syncCatalogue(db);
const clerk = labClerk({ what: WHAT });

const isAll = process.argv.includes("--all");
for (const [scene, setting] of Object.entries(SCENES)) {
  const picked = process.argv.slice(2).filter((one) => one in SCENES);
  if (picked.length > 0 && !picked.includes(scene)) continue;
  const rounds = Object.entries(REASONS).map(async ([kind, reasonFor]) => {
    const talks = Array.from({ length: TIMES }, (_, sample) =>
      PEOPLE.map((one) => callOn(one, setting, reasonFor(one.reason, one.name), sample)),
    );
    return { kind, calls: await Promise.all(talks.flat()) };
  });
  for (const { kind, calls } of await Promise.all(rounds)) {
    const told = calls.filter(({ isTold }) => isTold);
    const kept = calls.filter(({ isKept }) => isKept);
    console.log(
      `${scene}, ${kind}: ${calls.length}통 가운데 때를 들음 ${told.length}, 기억에 남음 ${kept.length}`,
    );
    if (!isAll) continue;
    for (const { name, said, notes, isTold, isKept } of calls) {
      console.log(`\n  ── ${name}${isTold ? ", 들음" : ""}${isKept ? ", 남음" : ""}`);
      for (const { who, text } of said) if (who !== "note") console.log(`  ${who}: ${text}`);
      for (const what of notes) console.log(`  * ${what}`);
    }
    console.log("");
  }
}
await db.close();
console.log(`쓴 돈 ${((await spentUsd(WHAT)) - before).toFixed(3)}달러`);
process.exit(0);

async function callOn(
  one: Someone,
  { at, now, exchanges }: (typeof SCENES)[keyof typeof SCENES],
  reason: string,
  sample: number,
) {
  const { name, level, job, hours, today } = one;
  const { group } = await createGroup(db, name);
  const friends = await addStarterFriends(db, group.id, "2026-03-01");
  const friend = friends.find((each) => each.name === one.friend);
  if (!friend) throw new Error(`${one.friend}이라는 친구가 없어요.`);
  await changeFriend(db, friend, { card: `${friend.card}\n\n${name} is an old friend of yours.` });
  const person = await addPerson(db, group.id, {
    name,
    goesBy: name,
    phone: "010-0000-0010",
    about: job,
  });
  const pickedUpAt = new Date(at);
  const call = await addCall(db, {
    friendId: friend.id,
    personId: person.id,
    direction: "to person",
    status: "finished",
    reason,
  });
  const { briefing, phrases, enoughWords } = await prepare(db, call, pickedUpAt);
  const { said } = await simulate({
    friend: friend.name,
    briefing,
    learner: { name, level, reason, about: `${job} ${hours}`, today: `${today} ${now}` },
    exchanges,
    sample,
    what: WHAT,
    minding: (brain) =>
      prompted(brain, {
        friend: friend.name,
        others: [],
        phrases,
        enoughWords,
        minutesLeft: () => Number.POSITIVE_INFINITY,
      }),
  });
  const endedAt = new Date(pickedUpAt.getTime() + 3 * 60_000);
  await changeCall(db, call.id, { transcript: said, pickedUpAt, endedAt });
  await reviewCall(db, clerk, call.id);
  const remembered = await memoriesOf(db, friend.id);
  const notes = remembered.filter(({ about }) => about === person.id).map(({ what }) => what);
  return {
    name,
    said,
    notes,
    isTold: said.some(({ who, text }) => who === "user" && one.good.test(text)),
    isKept: notes.some((what) => one.good.test(what)),
  };
}
