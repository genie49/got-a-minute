// 호스트 에이전트가 도구 설명만 보고 일을 해내는지 보려고 띄우는 서버예요. 도구와 데이터베이스는 진짜고, 전화와
// 모델만 가짜라서 돈이 들지 않아요. 빈 그룹 하나와, 실험 06의 두 주 통화를 그대로 넣은 그룹 하나가 있어요.
//
//   node experiments/07-host-tools/rehearsal.ts     먼저 experiments/06-two-weeks/run.ts를 돌려야 해요.
import { readFile, writeFile } from "node:fs/promises";
import { mock } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { addCall, changeCall } from "../../src/calls/calls.ts";
import type { Phone } from "../../src/calls/phone.ts";
import { PretendLine, PretendSenses } from "../../src/calls/pretend.ts";
import { Switchboard } from "../../src/calls/switchboard.ts";
import type { Said } from "../../src/conversation/turn.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { markTold, newsOf } from "../../src/friends/news.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { changeFriend } from "../../src/group/friends.ts";
import { createGroup } from "../../src/group/groups.ts";
import { daysAfter } from "../../src/group/local-time.ts";
import { addPerson, relate } from "../../src/group/people.ts";
import { createHostServer } from "../../src/host/server.ts";
import { syncCatalogue } from "../../src/learning/expressions.ts";
import { type Memory, remember } from "../../src/memory/memories.ts";
import type { Phrase } from "../../src/review/language.ts";
import { PretendClerk } from "../../src/review/pretend.ts";
import { type Review, reviewCall } from "../../src/review/review.ts";
import { LIVES, RELATIONSHIPS, START } from "../06-two-weeks/lives.ts";

interface TwoWeeks {
  calls: { day: number; friend: string; person: string; said: Said[]; review: Review }[];
  memories: Memory[][];
  news: { friend: string; topic: string; since: string; toldTo: string[] }[];
}

const LAB = new URL("../../data/lab/", import.meta.url);
const PORT = 8787;
/** 두 주 통화가 끝난 다음 날 저녁 8시예요. */
const NOW = new Date(`${daysAfter(START, 17)}T20:00:00+09:00`);
const KNOWN_AS: Record<string, { name: string; phone: string }> = {
  Minjun: { name: "민준", phone: "010-1234-5678" },
  Seoyeon: { name: "서연", phone: "010-1234-5679" },
  Doyun: { name: "도윤", phone: "010-1234-5670" },
};
const NO_NOTES = { secrets: [], notes: [], mine: [], outdated: [], told: [] };
const WAITING_FOR_FEEDBACK = 3;

const startedAt = performance.now();
mock.timers.enable({ apis: ["Date"], now: NOW });
setInterval(() => mock.timers.setTime(NOW.getTime() + performance.now() - startedAt), 200);

const db = await pretendDatabase();
await syncCatalogue(db);
const empty = await createGroup(db, "새 그룹");
await numbered(empty.group.id, 1);
const twoWeeks = await createGroup(db, "두 주 지난 그룹");
await livingTwoWeeks(twoWeeks.group.id, await numbered(twoWeeks.group.id, 3));

const talking: PretendSenses[] = [];
const board = new Switchboard({
  db,
  clerk: clerkFor({
    summary: "저녁에 밥을 또 태운 이야기를 했어요.",
    stuck: [
      { quote: "It smells 탄내.", say: "it smells burnt", meaning: "탄내가 나다", level: 2 },
    ].map((one) => ({ ...one, example: "Something smells burnt in here.", isReusable: true })),
    missed: [],
    better: [{ quote: "I burned again the rice.", say: "I burned the rice again." }],
  }),
  turnOnPhone: () => pretendPhone(),
  sensesFor() {
    const senses = new PretendSenses((heard) => {
      if (/bye/i.test(heard)) return "Go save your kitchen. Bye! [hang up]";
      return heard.includes("탄내") ? "Again? What happened this time?" : "Hey, it's me! You busy?";
    });
    talking.push(senses);
    return senses;
  },
});
await board.open();
createHostServer({ db, switchboard: board }).listen(PORT, "127.0.0.1", async () => {
  await writeFile(
    new URL("host-keys.json", LAB),
    JSON.stringify({ new: empty.key, twoWeeks: twoWeeks.key }),
  );
  console.log(`http://127.0.0.1:${PORT}/mcp 준비됐어요. 키는 data/lab/host-keys.json에 있어요.`);
});

/** 걸면 받아서 세 마디 하고 끊는 전화예요. */
function pretendPhone(): Phone {
  return {
    isConnected: true,
    async dial() {
      const line = new PretendLine();
      void (async () => {
        await sleep(1500);
        line.pickUp();
        for (const text of [
          "Hello?",
          "I burned again the rice. It smells 탄내.",
          "I don't know, I was watching a drama. Okay, I have to clean now. Bye!",
        ]) {
          await sleep(1500);
          line.makeSound();
          talking.at(-1)?.hears(text);
        }
        await sleep(3000);
        line.hangUp();
      })();
      return { id: crypto.randomUUID(), line };
    },
    close() {},
    async settled() {},
  };
}

async function numbered(groupId: string, from: number) {
  const friends = await addStarterFriends(db, groupId, START);
  return Promise.all(
    friends.map((friend, index) =>
      changeFriend(db, friend, { phone: `010-0000-000${from + index}` }),
    ),
  );
}

async function livingTwoWeeks(groupId: string, friends: Awaited<ReturnType<typeof numbered>>) {
  const { calls, memories, news }: TwoWeeks = JSON.parse(
    await readFile(new URL("two-weeks.json", LAB), "utf8"),
  );
  const people = new Map<string, string>();
  for (const { name: goesBy, about } of LIVES) {
    const known = KNOWN_AS[goesBy];
    if (!known) throw new Error(`KNOWN_AS에 없는 사람이에요: ${goesBy}`);
    const person = await addPerson(db, groupId, { ...known, goesBy, about });
    people.set(goesBy, person.id);
  }
  const idOf = (name: string) => people.get(name) as string;
  for (const [one, other, description] of RELATIONSHIPS) {
    await relate(db, { one: idOf(one), other: idOf(other), description });
  }
  const inOrder = calls.toSorted((a, b) => a.day - b.day);
  for (const [index, { day, friend, person, said, review }] of inOrder.entries()) {
    const at = new Date(`${daysAfter(START, day)}T19:30:00+09:00`);
    const { id } = await addCall(db, {
      friendId: friends.find(({ name }) => name === friend)?.id as string,
      personId: idOf(person),
      direction: "to person",
      status: "finished",
    });
    const endedAt = new Date(at.getTime() + 6 * 60_000);
    await changeCall(db, id, { transcript: said, rangAt: at, pickedUpAt: at, endedAt });
    await reviewCall(db, clerkFor(review), id);
    if (index < calls.length - WAITING_FOR_FEEDBACK) {
      await changeCall(db, id, { feedback: "이야기해 줬어요." });
    }
  }
  await rememberAll(memories, friends, people);
  for (const friend of friends) {
    const mine = await newsOf(db, friend.id);
    for (const { topic, since, toldTo } of news.filter((one) => one.friend === friend.name)) {
      const ids = mine.filter((one) => one.topic === topic && one.since === since);
      for (const name of toldTo) {
        await markTold(
          db,
          ids.map(({ id }) => id),
          idOf(name),
          null,
        );
      }
    }
  }
}

/** 저장해 둔 기억은 그때 만든 id로 사람을 가리켜서, 기억에 가장 많이 나온 이름으로 누구인지 알아내요. */
async function rememberAll(
  memories: Memory[][],
  friends: { id: string }[],
  people: Map<string, string>,
) {
  const texts = new Map<string, string>();
  for (const { about, what } of memories.flat()) {
    if (about) texts.set(about, `${texts.get(about) ?? ""} ${what}`);
  }
  const times = (text: string, name: string) => text.split(name).length;
  const newId = (old: string | null) => {
    const text = old && texts.get(old);
    if (!text) return null;
    const [name = ""] = [...people.keys()].toSorted((a, b) => times(text, b) - times(text, a));
    return people.get(name) ?? null;
  };
  for (const [index, kept] of memories.entries()) {
    const friendId = friends[index]?.id as string;
    for (const { callId: _, ...one } of kept.filter(({ isOutdated }) => !isOutdated)) {
      await remember(db, friendId, { ...one, about: newId(one.about), toldBy: newId(one.toldBy) });
    }
  }
}

/** 모델 대신, 이미 되짚어 둔 것을 그대로 적어요. */
function clerkFor({
  summary,
  stuck,
  missed,
  better,
}: Pick<Review, "summary" | "stuck" | "missed" | "better">) {
  const hard = ["beginner", "everyday", "fluent", "idiom"];
  const asWritten = ({ level, isReusable, ...rest }: Phrase) => {
    return { ...rest, hard: hard[level - 1], again: isReusable, is_name: false };
  };
  return new PretendClerk(NO_NOTES, {
    summary,
    stuck: stuck.map(asWritten),
    missed: missed.map(asWritten),
    better: better.map((one) => ({ ...one, sounds: "odd" })),
    misused: [],
  });
}
