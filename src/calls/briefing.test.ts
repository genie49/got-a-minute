import assert from "node:assert/strict";
import { test } from "node:test";
import type { Story } from "../friends/news.ts";
import type { Memory } from "../memory/memories.ts";
import { brief, type Facts, mannerFor } from "./briefing.ts";
import { spokenDate, spokenNow } from "./spoken-date.ts";

const group = {
  id: "group",
  name: "친구들",
  timezone: "Asia/Seoul",
  callsFrom: "10:00",
  callsUntil: "21:00",
  callsPerDay: 2,
  callMinutes: 10,
  monthlyMinutes: 50,
};
const friend = {
  id: "emma",
  groupId: "group",
  name: "Emma",
  gender: "woman",
  phone: null,
  voiceId: "voice",
  card: "You are Emma.",
} as const;
const personNamed = (goesBy: string) => ({
  id: goesBy.toLowerCase(),
  groupId: "group",
  name: goesBy,
  goesBy,
  phone: "+821012345678",
  about: "",
  birthday: null,
  hostNotes: "OPIc IH",
  talkSpeed: 100,
  noCalls: null,
  isRecorded: false,
});
const [minjun, seoyeon] = [personNamed("Minjun"), personNamed("Seoyeon")];
const memory = (about: string | null, what: string, more: Partial<Memory> = {}): Memory => ({
  id: what,
  friendId: friend.id,
  about,
  what,
  happensOn: null,
  isLasting: false,
  isPrivate: false,
  toldBy: null,
  callId: null,
  learnedOn: "2026-01-02",
  isOutdated: false,
  isOver: false,
  ...more,
});
const story = (topic: string, since: string, isTold = false): Story => ({
  topic,
  parts: [{ id: topic, friendId: friend.id, topic, since, what: `News about ${topic}.`, isTold }],
});
const facts = (more: Partial<Facts> = {}): Facts => ({
  friend,
  person: minjun,
  caller: "friend",
  group,
  now: new Date("2026-01-09T10:12:00Z"),
  reason: "",
  history: { lastTalkedAt: new Date("2026-01-06T10:00:00Z"), timesTalked: 3, missed: null },
  stories: [],
  otherStories: [],
  memories: [],
  others: [{ person: seoyeon, relationship: "cousins" }],
  otherFriend: undefined,
  phrases: [],
  level: 2,
  ...more,
});

test("날짜를 계산하지 않아도 되게 말로 풀어 준다", () => {
  assert.equal(
    spokenNow(new Date("2026-01-09T10:12:00Z"), "Asia/Seoul"),
    "Friday evening, 7:12 PM, January 9",
  );
  assert.equal(spokenDate("2026-01-10", "2026-01-09"), "tomorrow");
  assert.equal(spokenDate("2026-01-12", "2026-01-09"), "on Monday, in 3 days");
  assert.equal(spokenDate("2025-12-19", "2026-01-09"), "on December 19, about 3 weeks ago");
});

test("그 사이 지나간 일은 어떻게 됐는지 모른다고 알려 준다", () => {
  const text = brief(
    facts({
      memories: [
        memory("minjun", "Minjun had an interview.", { happensOn: "2026-01-07" }),
        memory("minjun", "Minjun is moving.", { happensOn: "2026-01-12" }),
        memory("minjun", "Minjun had a recital.", { happensOn: "2026-01-06", isOver: true }),
      ],
    }),
  );
  assert.match(
    text,
    /interview\. \(That was on Wednesday, 2 days ago\. You haven't heard how it went\.\)/,
  );
  assert.match(text, /recital\. \(That was on Tuesday, 3 days ago\.\)/);
  assert.match(text, /moving\. \(That is on Monday, in 3 days\.\)/);
});

test("그날 뒤로 통화한 사람에게는 어떻게 됐냐고 또 묻지 않게 한다", () => {
  const plan = { happensOn: "2026-01-05", learnedOn: "2026-01-02" };
  const text = brief(
    facts({
      memories: [
        memory("minjun", "Minjun has an interview.", plan),
        memory("seoyeon", "Seoyeon has a race.", { ...plan, toldBy: "seoyeon" }),
      ],
    }),
  );
  assert.match(text, /an interview\. \(That was on Monday, 4 days ago\.\)/);
  assert.match(
    text,
    /a race\. \(That was on Monday, 4 days ago\. You haven't heard how it went\.\)/,
  );
});

test("그날이 되면 아직 안 끝났을 수 있다고 알려 주고, 자기 일은 못 들었다고 하지 않는다", () => {
  const today = { happensOn: "2026-01-09" };
  const text = brief(
    facts({
      memories: [
        memory("minjun", "Minjun has an interview.", today),
        memory("minjun", "Minjun saw the dentist.", { ...today, learnedOn: "2026-01-09" }),
        memory(null, "Emma has a road test.", { happensOn: "2026-01-07" }),
      ],
    }),
  );
  assert.match(text, /an interview\. \(That is today\. It may not have happened yet\.\)/);
  assert.match(text, /the dentist\. \(That is today\.\)/);
  assert.match(text, /a road test\. \(That was on Wednesday, 2 days ago\.\)/);
});

test("통화가 많이 쌓여도 오래갈 일과 아직 오지 않은 일은 보인다", () => {
  const chores = Array.from({ length: 60 }, (_, day) =>
    memory("minjun", `Minjun did chore ${day}.`),
  );
  const text = brief(
    facts({
      memories: [
        memory("minjun", "Minjun is from Tongyeong.", { isLasting: true }),
        memory("minjun", "Minjun is seeing the dentist.", { happensOn: "2026-01-20" }),
        memory("seoyeon", "Seoyeon is running a marathon.", { happensOn: "2026-01-04" }),
        memory("seoyeon", "Seoyeon is moving.", { happensOn: "2025-12-04" }),
        ...chores,
        ...chores.map(({ what }) => memory("seoyeon", what.replace("Minjun", "Seoyeon"))),
      ],
    }),
  );
  assert.match(text, /from Tongyeong/);
  assert.match(text, /the dentist/);
  assert.match(text, /a marathon/);
  assert.match(text, /Minjun did chore 59/);
  assert.doesNotMatch(text, /chore 20\.|is moving/);
});

test("비밀은 말해 준 사람과 통화할 때만 보인다", () => {
  const memories = [
    memory("minjun", "Minjun wants to quit.", { isPrivate: true, toldBy: "minjun" }),
    memory("minjun", "There's a surprise party for Minjun.", {
      isPrivate: true,
      toldBy: "seoyeon",
    }),
    memory("seoyeon", "Seoyeon started running.", { toldBy: "minjun" }),
    memory(null, "Emma promised to keep quiet about it.", { isPrivate: true, toldBy: "minjun" }),
  ];
  const toMinjun = brief(facts({ memories }));
  assert.match(toMinjun, /wants to quit/);
  assert.match(toMinjun, /keep quiet/);
  assert.doesNotMatch(toMinjun, /surprise party/);
  assert.match(toMinjun, /Seoyeon started running\. \(Minjun told you\.\)/);
  const others = [{ person: minjun, relationship: "cousins" }];
  const toSeoyeon = brief(facts({ memories, person: seoyeon, others }));
  assert.doesNotMatch(toSeoyeon, /wants to quit|keep quiet/);
  assert.match(toSeoyeon, /surprise party/);
});

test("이미 말한 소식은 물어볼 때만 이야기하게 따로 적고, 말하지 않은 채 오래된 소식은 뺀다", () => {
  const text = brief(
    facts({
      stories: [
        story("cats", "2026-01-08"),
        story("onions", "2026-01-07", true),
        story("van", "2025-12-01"),
      ],
    }),
  );
  const [mine = "", told = ""] = text.split("What you already told Minjun");
  assert.match(mine, /News about cats/);
  assert.doesNotMatch(mine, /News about onions/);
  assert.match(told, /- on Wednesday, 2 days ago: "News about onions\."/);
  assert.doesNotMatch(text, /News about van/);
});

test("말해 준 이야기가 그 뒤로 이어졌으면, 상대가 모르는 최근 일까지 알려 준다", () => {
  const { parts, topic } = story("van", "2025-12-01", true);
  const later = [...story("van", "2025-12-08").parts, ...story("van", "2025-12-12").parts];
  const text = brief(facts({ stories: [{ topic, parts: [...parts, ...later] }] }));
  assert.match(
    text,
    /ago: "News about van\." What Minjun hasn't heard yet, on December 12, about 4 weeks ago: "News about van\."/,
  );
});

test("처음 통화할 때는 서로 처음이라고 알려 주고, 사용자가 걸면 전화한 이유를 지어내지 않게 한다", () => {
  const history = { lastTalkedAt: null, timesTalked: 0, missed: null };
  const first = brief(facts({ history, reason: "To say hi." }));
  assert.match(first, /first time/);
  assert.match(first, /What it's about: To say hi\./);
  const inbound = brief(facts({ caller: "user" }));
  assert.match(inbound, /Minjun is calling you\./);
  assert.doesNotMatch(inbound, /What it's about/);
});

test("처음 통화할 때는 번호를 준 친구에게 아무것도 듣지 못했다고 알려 준다", () => {
  const history = { lastTalkedAt: null, timesTalked: 0, missed: null };
  const otherFriend = { ...friend, id: "victor", name: "Victor" };
  const nothing = /Victor gave me your number, but didn't tell me a thing about you/;
  assert.match(brief(facts({ history, otherFriend })), nothing);
  assert.doesNotMatch(brief(facts({ otherFriend })), nothing);
  const memories = [memory("minjun", "Minjun has a cat.")];
  assert.doesNotMatch(brief(facts({ history, otherFriend, memories })), nothing);
});

test("카드에 나오는 사람과는 처음 통화해도 원래 아는 사이라고 알려 준다", () => {
  const history = { lastTalkedAt: null, timesTalked: 0, missed: null };
  const otherFriend = { ...friend, id: "victor", name: "Victor" };
  const cardSaying = (card: string) => ({ ...friend, card });
  const classmate = cardSaying("You are Emma. You went to college with Minjun.");
  const known = facts({ history, otherFriend, friend: classmate });
  const calling = brief(known);
  assert.match(calling, /already know each other, .+, so say who's calling\./);
  assert.doesNotMatch(calling, /gave you the number|get to know each other/);
  assert.match(brief({ ...known, caller: "user" }), /never talked on the phone before\./);
  const other = cardSaying("You are Emma. You went to college with Minjung and Kim-Minjun.");
  assert.match(brief({ ...known, friend: other }), /Victor gave you the number/);
});

test("받지 못한 전화를 보고 다시 걸어오면 왜 걸었는지 떠올리게 한다", () => {
  const missed = {
    at: new Date("2026-01-09T09:50:00Z"),
    reason: "The cat had kittens.",
    wasPickedUp: false,
  };
  const history = { lastTalkedAt: null, timesTalked: 0, missed };
  const back = brief(facts({ caller: "user", history }));
  assert.match(back, /calling you back\. You called 22 minutes ago/);
  assert.match(back, /What it's about: The cat had kittens\./);
  const again = brief(facts({ history, reason: "New reason." }));
  assert.match(again, /You also tried 22 minutes ago/);
  assert.doesNotMatch(again, /The cat had kittens/);
  const cutShort = { ...history, missed: { ...missed, wasPickedUp: true } };
  const later = brief(facts({ caller: "user", history: cutShort }));
  assert.match(
    later,
    /calling you back\. You called 22 minutes ago, but you two barely got to talk/,
  );
  assert.match(later, /What it's about: The cat had kittens\./);
});

test("친구에게는 배우는 사람, 수준, 목표 같은 말을 보여 주지 않는다", () => {
  for (const level of [1, 2, 3, 4]) {
    const text = brief(facts({ level }));
    assert.doesNotMatch(text, /\b(?:level|learner|student|teach|lesson|practi[cs]e|OPIc|TOEIC)\b/i);
  }
  assert.notEqual(mannerFor(1, "Minjun"), mannerFor(3, "Minjun"));
});
