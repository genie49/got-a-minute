import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, mock, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import { addCall, callsIn, callWithId, changeCall, changePlanned, claim } from "../calls/calls.ts";
import { prepare } from "../calls/prepare.ts";
import { PretendPhone, PretendSenses } from "../calls/pretend.ts";
import { Switchboard } from "../calls/switchboard.ts";
import type { Database } from "../database/database.ts";
import { pretendDatabase } from "../database/pretend.ts";
import { addStarterFriends } from "../friends/starters.ts";
import { friendsIn } from "../group/friends.ts";
import { changeGroup, createGroup, type Group } from "../group/groups.ts";
import { daysAfter, localDate } from "../group/local-time.ts";
import { peopleIn } from "../group/people.ts";
import { syncCatalogue } from "../learning/expressions.ts";
import { type Clue, follow } from "../learning/level.ts";
import { addClue, noteLevel } from "../learning/level-clues.ts";
import { canHear, changeMemory, memoriesOf } from "../memory/memories.ts";
import { PretendClerk } from "../review/pretend.ts";
import { reviewCall } from "../review/review.ts";
import { INSTRUCTIONS } from "./instructions.ts";
import { createHostServer, TOOLS } from "./server.ts";

let db: Database;
let board: Switchboard;
let phones: PretendPhone[];
let url: URL;
let server: ReturnType<typeof createHostServer>;
const clients: Client[] = [];

before(async () => {
  // Node 22의 테스트 러너는 바쁠 때, 테스트가 찍은 한글을 테스트 결과로 잘못 읽고 실패해요.
  mock.method(console, "log", () => {});
  db = await pretendDatabase();
  await syncCatalogue(db);
  phones = [];
  board = new Switchboard({
    db,
    clerk: new PretendClerk(),
    turnOnPhone: (_, onRing) => {
      const phone = new PretendPhone(onRing);
      phones.push(phone);
      return phone;
    },
    sensesFor: () => new PretendSenses(() => "Hey!"),
  });
  await board.open();
  server = createHostServer({ db, switchboard: board });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
});
after(async () => {
  await Promise.all(clients.map((client) => client.close()));
  await board.close();
  server.closeAllConnections();
  server.close();
  await db.close();
});

type Era = "auto" | "legacy";
async function hostOf(key: string, mode: Era = "auto") {
  const client = new Client({ name: "host", version: "1" }, { versionNegotiation: { mode } });
  const headers = { authorization: `Bearer ${key}` };
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  clients.push(client);
  /** 도구를 부르고 결과를 읽어요. 안 된다고 하면 그 이유를 던져요. */
  // biome-ignore lint/suspicious/noExplicitAny: 도구마다 결과의 모양이 달라요.
  const use = async (name: string, input: object = {}): Promise<any> => {
    const { content, isError } = await client.callTool({ name, arguments: { ...input } });
    const text = (content as { text: string }[])[0]?.text ?? "";
    if (isError) throw new Error(text);
    return /^[[{]/.test(text) ? JSON.parse(text) : text;
  };
  return { client, use };
}

async function newGroup(): Promise<{ group: Group; key: string }> {
  const made = await createGroup(db, "친구들");
  const today = localDate(new Date(), made.group.timezone);
  await addStarterFriends(db, made.group.id, today);
  return made;
}

const minjun = { name: "민준", goes_by: "Minjun", phone: "010-1234-5678" };
const seoyeon = { name: "서연", goes_by: "Seoyeon", phone: "010-1234-5679" };
/** 테스트를 언제 돌려도 지금 바로 걸 수 있게 해요. */
const callAnytime = (group: Group) =>
  changeGroup(db, group.id, { callsFrom: "00:00", callsUntil: "24:00" });

/** 다음 날 저녁이라 언제 돌려도 걸 수 있는 때예요. */
const tomorrow = () => `${daysAfter(localDate(new Date(), "Asia/Seoul"), 1)}T19:30`;

test("키가 없거나 틀리면 아무것도 보여 주지 않아요", async () => {
  const ask = (headers: Record<string, string>) =>
    fetch(url, { method: "POST", headers, body: "{}" }).then(({ status }) => status);
  assert.equal(await ask({}), 401);
  assert.equal(await ask({ authorization: "Bearer gam_example" }), 401);
  const health = await fetch(new URL("/health", url));
  assert.equal(health.status, 200);
});

test("새 방식과 예전 방식의 호스트가 모두 같은 도구를 봐요", async () => {
  const { key } = await newGroup();
  for (const mode of ["auto", "legacy"] as const) {
    const { client, use } = await hostOf(key, mode);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map(({ name }) => name),
      TOOLS.map(({ name }) => name),
    );
    assert.ok(tools.every(({ description }) => description));
    assert.match(client.getInstructions() ?? "", /get_overview/);
    assert.equal((await use("get_group")).friends.length, 2);
  }
});

const GUIDE = "skill://grow-english/SKILL.md";
const ALWAYS_ON = "skill://grow-english/always-on.md";

test("영어를 늘리는 지침을 스킬로도, 스킬을 모르는 호스트에게는 리소스로도 줘요", async () => {
  const { key } = await newGroup();
  for (const mode of ["auto", "legacy"] as const) {
    const { client } = await hostOf(key, mode);
    const skills = new SkillsClient(client);
    const [skill, ...others] = (await skills.list()).skills;
    assert.ok(skill);
    assert.equal(others.length, 0);
    assert.equal((await skills.read(skill)).frontmatter?.name, "grow-english");
    assert.match((await skills.read(skill, "always-on.md")).text ?? "", /반복 작업/);

    // 목록에는 SKILL.md만 있어서, 딸린 글의 주소도 처음 받는 글에 있어야 찾을 수 있어요.
    const { resources } = await client.listResources();
    assert.deepEqual(
      resources.map(({ uri }) => uri),
      [GUIDE],
    );
    for (const uri of [GUIDE, ALWAYS_ON]) {
      assert.ok(INSTRUCTIONS.includes(uri), `${uri}를 읽으라는 말이 없어요.`);
      const [read] = (await client.readResource({ uri })).contents;
      assert.ok(read && "text" in read && read.text.length > 1000);
    }
  }
});

test("지침이 가리키는 도구와 입력과 결과의 이름은 모두 진짜로 있어요", async () => {
  const { client } = await hostOf((await newGroup()).key);
  const texts = [INSTRUCTIONS];
  for (const uri of [GUIDE, ALWAYS_ON]) {
    const [read] = (await client.readResource({ uri })).contents;
    if (read && "text" in read) texts.push(read.text);
  }
  const { tools } = await client.listTools();
  const known = JSON.stringify(tools).match(/[a-z]+(?:_[a-z]+)*/g) ?? [];
  const named = texts.flatMap((text) => text.match(/(?<=`)[a-z_]+(?=`)|\b[a-z]+_[a-z_]+\b/g) ?? []);
  assert.ok(named.length > 40);
  // remove_로 시작하는 도구처럼 앞부분만 적기도 해요.
  const isReal = (name: string) =>
    known.some((one) => (name.endsWith("_") ? one.startsWith(name) : one === name));
  assert.deepEqual(
    [...new Set(named)].filter((name) => !isReal(name)),
    [],
  );
});

test("사용자를 넣고 관계와 수준을 적으면 한눈에 볼 수 있어요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", {
    ...minjun,
    about: "Works at a design studio.",
    host_notes: "3월에 OPIc IH",
  });
  await use("add_person", seoyeon);
  const slower = await use("change_person", { person: "Seoyeon", talk_speed: 65 });
  assert.equal(slower.talk_speed, 65);
  await assert.rejects(use("change_person", { person: "Seoyeon", talk_speed: 30 }));
  await assert.rejects(use("add_person", { ...seoyeon, phone: "010-1234-0000" }), /change_person/);
  await assert.rejects(use("add_person", { ...minjun, goes_by: "민준" }), /영어 글자/);
  await assert.rejects(use("add_person", { ...seoyeon, goes_by: "Seo", phone: "12" }), /전화번호/);

  // 이름 하나가 둘을 가리키면 누구 이야기인지 알 수 없어요.
  const third = { name: "지우", phone: "010-1234-0000" };
  for (const goes_by of ["Victor", "minjun", "EMMA"]) {
    await assert.rejects(use("add_person", { ...third, goes_by }), /이미 있는 이름/);
  }
  await assert.rejects(use("change_person", { person: "서연", goes_by: "Minjun" }), /이미 있는/);
  await assert.rejects(use("change_friend", { friend: "Victor", name: "Minjun" }), /이미 있는/);
  const respelled = await use("change_person", { person: "서연", goes_by: "SeoYeon" });
  assert.equal(respelled.goes_by, "SeoYeon");
  await use("change_person", { person: "서연", goes_by: "Seoyeon" });

  await use("set_relationship", { one: "민준", other: "seoyeon", description: "cousins" });
  const { people } = await use("get_group");
  assert.deepEqual(people[0].relationships, { "Seoyeon (서연)": "cousins" });
  assert.equal(people[0].phone, "+821012345678");

  const { level } = await use("record_level", { person: "Minjun", from: "test", grade: "IH" });
  assert.equal(level.now, "IH");
  // 같은 날 다시 적으면 잘못 적은 등급을 대신해요.
  await use("record_level", { person: "Seoyeon", from: "test", grade: "AL" });
  const fixed = await use("record_level", { person: "Seoyeon", from: "test", grade: "NH" });
  const { level: alone, talk_speed } = await use("get_learning", { person: "Seoyeon" });
  assert.equal(talk_speed, 65);
  assert.deepEqual([fixed.level.now, alone.history.length], ["NH", 1]);
  // 앞으로 볼 시험을 적어 두면, 그 뒤의 통화보다 나중에 잰 등급으로 셈해요.
  const goal = { person: "Seoyeon", from: "test", grade: "AL", on: tomorrow().slice(0, 10) };
  await assert.rejects(use("record_level", goal), /host_notes/);
  const overview = await use("get_overview");
  assert.equal(overview.people[0].level, "IH");
  assert.equal(overview.people[0].host_notes, "3월에 OPIc IH");
  assert.deepEqual(overview.calls.minutes_this_month, { used: 0, limit: 50 });
  assert.equal(overview.people[1].last_talked, null);
  assert.match(overview.friends[0].phone, /번호가 없어서/);
  assert.ok(overview.friends[0].fresh_news[0].not_told.length === 2);
  await assert.rejects(
    use("get_learning", { person: "지우" }),
    /Minjun \(민준\), Seoyeon \(서연\)/,
  );
});

test("전화를 예약하고, 바꾸고, 취소해요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  const plan = { friend: "Emma", person: "Minjun", reason: "You want to hear about the trip." };
  const night = `${tomorrow().slice(0, 10)}T23:00`;
  await assert.rejects(use("plan_call", { ...plan, at: night }), /10:00부터 21:00까지/);
  for (const at of ["내일 저녁", "2027-02-30T19:30"]) {
    await assert.rejects(use("plan_call", { ...plan, at }), /처럼 적어 주세요/);
  }
  await assert.rejects(
    use("plan_call", { ...plan, at: tomorrow(), expressions: ["no such thing"] }),
    /목록에 없는 표현/,
  );
  const { call, planned_expressions } = await use("plan_call", {
    ...plan,
    at: tomorrow(),
    expressions: ["it depends on"],
  });
  assert.deepEqual(planned_expressions, ["It depends on …"]);
  const later = `${tomorrow().slice(0, 10)} 20:15`;
  const moved = await use("change_planned_call", { call, at: later });
  assert.deepEqual([moved.at, moved.reason], [later, plan.reason]);
  assert.deepEqual(moved.planned_expressions, ["It depends on …"]);
  // 호스트는 도구를 나란히 부르기도 해요.
  const sooner = `${tomorrow().slice(0, 10)} 18:00`;
  await Promise.all([
    use("change_planned_call", { call, at: sooner }),
    use("change_planned_call", { call, reason: "You want to see the photos." }),
  ]);
  const both = await use("get_call", { call });
  assert.deepEqual([both.at, both.reason], [sooner, "You want to see the photos."]);
  assert.equal((await use("get_overview")).people[0].planned[0].call, call);

  await use("plan_call", { ...plan, friend: "Victor", at: tomorrow() });
  await assert.rejects(use("plan_call", { ...plan, at: tomorrow() }), /하루에 2번까지/);
  assert.equal((await use("cancel_call", { call })).status, "cancelled");
  await assert.rejects(use("cancel_call", { call }), /이미 끝난/);
  await assert.rejects(use("change_planned_call", { call, at: later }), /새로 예약/);
  const [left] = await use("list_calls", { status: "planned" });
  assert.deepEqual([left.friend, left.planned_expressions], ["Victor", []]);

  // 다른 서버가 벌써 걸기 시작했어요.
  await claim(db, left.call, new Date(`${tomorrow()}:00+09:00`));
  assert.equal(await changePlanned(db, left.call, { status: "cancelled" }), undefined);
  await assert.rejects(use("change_planned_call", { call: left.call, at: later }), /새로 예약/);
  await assert.rejects(use("cancel_call", { call: left.call }), /이 서버가 맡은 통화가 아니/);
  assert.equal((await use("get_call", { call: left.call })).status, "ringing");
});

test("쉬는 동안에는 걸지 않고, 지나면 저절로 다시 걸 수 있어요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  const [day, at] = [tomorrow().slice(0, 10), tomorrow()];
  const plan = { friend: "Emma", person: "Minjun", reason: "You miss Minjun." };
  const rest = (from: string, until: string | null) =>
    use("change_person", { person: "Minjun", no_calls: { from, until } });
  const asked = await use("add_person", { ...seoyeon, no_calls: { until: null } });
  assert.deepEqual(asked.no_calls, { from: daysAfter(day, -1), until: null });
  await assert.rejects(use("plan_call", { ...plan, person: "Seoyeon", at }), /따로 말할 때까지/);
  await assert.rejects(rest(day, daysAfter(day, -1)), /첫날보다 일러요/);
  const { call } = await use("plan_call", { ...plan, at });
  const { will_not_ring } = await rest(day, daysAfter(day, 1));
  assert.deepEqual(
    will_not_ring.map((one: { call: string }) => one.call),
    [call],
  );
  await assert.rejects(use("plan_call", { ...plan, at }), /쉬/);
  // 그대로 두면 걸 때가 되어도 걸지 않고, 호스트가 볼 수 있게 까닭을 남겨요.
  await board.tick(new Date(`${at}:00+09:00`));
  const [person] = (await use("get_overview")).people;
  assert.deepEqual(person.no_calls, { from: day, until: daysAfter(day, 1) });
  const [unreached] = person.not_reached_this_week;
  assert.deepEqual([unreached.call, unreached.status], [call, "cancelled"]);
  assert.ok(unreached.ended_because);
  const next = `${daysAfter(day, 2)}T19:30`;
  assert.equal((await use("plan_call", { ...plan, at: next })).status, "planned");
  await use("change_person", { person: "Minjun", no_calls: null });
  assert.equal((await use("plan_call", { ...plan, at })).status, "planned");

  assert.equal((await use("change_group", { calls_from: "09:00" })).will_not_ring, undefined);
  const narrowed = await use("change_group", { calls_until: "19:00" });
  assert.deepEqual(
    narrowed.will_not_ring.map((one: { at: string }) => one.at.slice(0, 10)).toSorted(),
    [day, next.slice(0, 10)],
  );
  for (const timezone of ["+09:00", "", "Mars/Base"]) {
    await assert.rejects(use("change_group", { timezone }), /모르는 시간대/);
  }
  assert.equal((await use("change_group", { timezone: "Europe/Paris" })).timezone, "Europe/Paris");
});

test("번호를 넣으면 전화기가 켜지고, 지금 바로 걸 수 있어요", async () => {
  const { group, key } = await newGroup();
  await callAnytime(group);
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  const request = { friend: "emma", person: "민준", reason: "You miss them." };
  await assert.rejects(use("call_now", request), /번호가 아직 없어요/);
  await use("change_friend", { friend: "Emma", phone: "010-0000-0001" });
  await assert.rejects(
    use("change_friend", { friend: "Victor", phone: "010-0000-0001" }),
    /이미 쓰는/,
  );
  const { call, status } = await use("call_now", request);
  assert.equal(status, "ringing");
  await assert.rejects(use("call_now", request), /통화 중/);
  assert.match(await use("cancel_call", { call }), /끊었어요/);
  const [made] = await callsIn(db, group.id);
  assert.equal(made?.id, call);
  await assert.rejects(use("change_friend", { friend: "Emma", phone: "" }), /전화번호로/);
});

test("통화 중인 사용자를 빼면 통화부터 끊어요", async () => {
  const { group, key } = await newGroup();
  await callAnytime(group);
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  await use("change_friend", { friend: "Emma", phone: "010-0000-0002" });
  await use("call_now", { friend: "Emma", person: "Minjun", reason: "You miss them." });
  const dialed = () => phones.flatMap((phone) => phone.dialed).at(-1);
  while (!dialed() || dialed()?.line.hasEnded) await new Promise((next) => setTimeout(next, 10));
  const { line } = dialed() ?? {};
  await use("remove_person", { person: "Minjun" });
  assert.ok(line?.hasEnded);
});

test("오래전에 통화한 사람도 마지막 통화가 보여요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  await use("add_person", seoyeon);
  const [emma] = await friendsIn(db, group.id);
  const [first, second] = await peopleIn(db, group.id);
  const call = await addCall(db, {
    friendId: emma?.id ?? "",
    personId: first?.id ?? "",
    direction: "to friend",
    status: "ringing",
  });
  const long = new Date(Date.now() - 40 * 86_400_000);
  await changeCall(db, call.id, {
    status: "finished",
    rangAt: long,
    pickedUpAt: long,
    endedAt: new Date(long.getTime() + 5 * 60_000),
  });
  await db.query(
    `insert into calls (friend_id, person_id, direction, status, rang_at)
     select $1, $2, 'to person', 'missed', now() - n * interval '1 hour'
     from generate_series(1, 250) as n`,
    [emma?.id, second?.id],
  );
  const { people } = await use("get_overview");
  assert.equal(people[0].last_talked.call, call.id);
  assert.equal(people[1].last_talked, null);
  assert.match(people[1].level, /아직 몰라요/);
});

test("받자마자 끊은 전화는 통화한 것으로 치지 않고, 닿지 못한 전화로 보여요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  const [emma] = await friendsIn(db, group.id);
  const [person] = await peopleIn(db, group.id);
  const call = await addCall(db, {
    friendId: emma?.id ?? "",
    personId: person?.id ?? "",
    direction: "to person",
    status: "ringing",
  });
  await changeCall(db, call.id, {
    status: "finished",
    pickedUpAt: new Date(Date.now() - 8000),
    endedAt: new Date(),
    transcript: [{ who: "user", text: "지금 바빠." }],
  });
  await reviewCall(db, new PretendClerk(), call.id);
  const [seen] = (await use("get_overview")).people;
  assert.deepEqual([seen.last_talked, seen.talked_this_week], [null, 0]);
  assert.deepEqual(seen.waiting_for_feedback, []);
  assert.equal(seen.not_reached_this_week[0].call, call.id);
});

test("통화를 보고 피드백하고, 표현을 떠올려 보게 한 결과를 남겨요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  const [emma] = await friendsIn(db, group.id);
  const [person] = await peopleIn(db, group.id);
  assert.ok(emma && person);
  const call = await addCall(db, {
    friendId: emma.id,
    personId: person.id,
    direction: "to friend",
    status: "ringing",
  });
  const now = new Date();
  await changeCall(db, call.id, {
    status: "finished",
    pickedUpAt: new Date(now.getTime() - 6 * 60_000),
    endedAt: now,
    transcript: [
      { who: "friend", text: "I ended up staying home. You?" },
      { who: "user", text: "I had a job interview today and it was so 뿌듯했어 you know." },
    ],
  });
  const clerk = new PretendClerk(
    {
      secrets: ["Minjun is looking for another job"],
      notes: [
        {
          about: "Minjun",
          quote: "I had a job interview today",
          what: "Minjun had a job interview.",
          day: localDate(now, "Asia/Seoul"),
          lasting: false,
          private: true,
          skip: false,
        },
      ],
      mine: [],
      outdated: [],
      told: [],
    },
    {
      summary: "면접 이야기를 했어요.",
      stuck: [
        {
          quote: "it was so 뿌듯했어",
          say: "I was really proud of myself",
          meaning: "뿌듯했어",
          example: "I finished the race and I was really proud of myself.",
          hard: "everyday",
          again: true,
          is_name: false,
        },
      ],
      missed: [],
      better: [],
      misused: [],
    },
  );
  await reviewCall(db, clerk, call.id);

  const before = (await use("get_overview")).people[0];
  assert.deepEqual(before.waiting_for_feedback, [call.id]);
  assert.deepEqual(before.not_reached_this_week, []);
  assert.equal(before.happening[0].only_for, "Minjun (민준)");
  assert.equal(before.last_talked.minutes, 6);
  assert.equal(before.quiz_ready, 2);
  const seen = await use("get_call", { call: call.id });
  assert.match(seen.transcript, /^Emma: I ended up/);
  assert.deepEqual(Object.keys(seen.review.stuck[0]), ["quote", "say", "meaning", "example"]);
  assert.equal(seen.review.stuck[0].meaning, "뿌듯했어");
  const [note] = seen.friend_remembered;
  assert.deepEqual([note.what, note.only_for], ["Minjun had a job interview.", "Minjun (민준)"]);
  await use("record_feedback", { call: call.id, feedback: "뿌듯했어를 이야기했어요." });
  assert.deepEqual((await use("get_overview")).people[0].waiting_for_feedback, []);

  const { quiz } = await use("get_learning", { person: "Minjun" });
  assert.equal(quiz[0].say, "I was really proud of myself");
  const practiced = await use("record_practice", {
    person: "Minjun",
    results: quiz.map(({ say }: { say: string }) => ({ say, result: "recalled" })),
  });
  assert.deepEqual([practiced[0].say, practiced[0].stage], [quiz[0].say, "used"]);
  assert.ok(practiced[0].ask_again_on > localDate(new Date(), "Asia/Seoul"));
  const after = await use("get_learning", { person: "Minjun" });
  assert.equal(after.quiz.length, 0);
  assert.equal(after.expressions.used.count, 2);

  await use("remove_expression", { person: "Minjun", say: "I was really proud of myself." });
  await assert.rejects(
    use("remove_expression", { person: "Minjun", say: "It depends on …" }),
    /knew/,
  );
});

test("친구의 기억과 생활 이야기를 고쳐요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  const friend = "Victor";
  const [memory] = await use("add_memory", {
    friend,
    about: "Minjun",
    what: "Minjun is allergic to peaches.",
  });
  // 친구의 자기 이야기는 그 친구에게만 들어가요.
  const [own, others] = await use("add_memory", { about: "Victor", what: "Victor can't swim." });
  assert.deepEqual([own.friend, others], ["Victor", undefined]);
  const exam = { about: "Minjun", what: "Minjun has an exam.", on: "2026-01-20" };
  // 날짜가 없으면 오래갈 일로 봐요.
  assert.equal(memory.lasting, true);
  assert.equal((await use("add_memory", { friend, ...exam }))[0].lasting, false);
  assert.equal((await use("list_memories", { friend })).length, 3);
  assert.equal((await use("list_memories", { friend, about: "victor" }))[0].about, "Victor");
  assert.equal((await use("list_memories", { friend: "Emma" })).length, 0);
  await use("change_memory", { friend, id: memory.id, outdated: true });
  assert.equal((await use("list_memories", { friend, text: "PEACH" })).length, 0);
  const all = { friend, text: "peach", include_outdated: true };
  assert.equal((await use("list_memories", all))[0].outdated, true);
  await use("remove_memory", { friend, id: memory.id });
  await assert.rejects(use("remove_memory", { friend, id: memory.id }), /그런 기억이 없어요/);

  const since = localDate(new Date(), "Asia/Seoul");
  const news = [
    { topic: "piano", since, what: "I bought a tiny piano." },
    { topic: "recital", since: daysAfter(since, 1), what: "My niece laughed at my recital." },
  ];
  const topics = (await use("write_news", { friend, news })).map(
    (one: { topic: string }) => one.topic,
  );
  assert.deepEqual(topics, ["piano", "recital"]);
  const seen = await use("get_friend", { friend });
  assert.ok(!seen.news.some(({ topic }: { topic: string }) => topic === "recital"));
  const { news: written } = await use("get_friend", { friend, include_upcoming: true });
  const about = (name: string) => written.find(({ topic }: { topic: string }) => topic === name);
  const [piano, recital] = [about("piano"), about("recital")];
  assert.deepEqual([piano.told_to, piano.not_yet], [[], undefined]);
  assert.deepEqual([recital.told_to, recital.not_yet], [undefined, true]);
  await use("remove_news", { friend, id: piano.id });
  await assert.rejects(use("remove_news", { friend: "Emma", id: piano.id }), /get_friend/);
});

test("호스트가 넣은 비밀은 적어 준 사람과 통화할 때만 떠올려요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  await use("add_person", seoyeon);
  const what = "Seoyeon is planning a surprise party for Minjun.";
  const added = await use("add_memory", { about: "Minjun", what, only_for: "서연" });
  const shown = added.map((one: { friend: string; only_for: string }) => [
    one.friend,
    one.only_for,
  ]);
  assert.deepEqual(shown, [
    ["Emma", "Seoyeon (서연)"],
    ["Victor", "Seoyeon (서연)"],
  ]);

  await use("add_memory", { about: "Minjun", what: "Minjun got a new desk." });
  const canTell = async (person: string) => {
    const memories = await use("list_memories", { about: "Minjun", to_tell: person });
    return memories.map((one: { friend: string; what: string }) => [one.friend, one.what]);
  };
  const desk = [
    ["Emma", "Minjun got a new desk."],
    ["Victor", "Minjun got a new desk."],
  ];
  assert.deepEqual(await canTell("Minjun"), desk);
  assert.equal((await canTell("Seoyeon")).length, 4);

  const [emma] = await friendsIn(db, group.id);
  assert.ok(emma);
  const hearers = async () => {
    const [memory] = await memoriesOf(db, emma.id);
    const people = await peopleIn(db, group.id);
    return people.filter(({ id }) => memory && canHear(memory, id)).map(({ goesBy }) => goesBy);
  };
  assert.deepEqual(await hearers(), ["Seoyeon"]);
  const change = { friend: "Emma", id: added[0].id };
  const mine = await use("change_memory", { ...change, only_for: "Minjun" });
  assert.equal(mine.only_for, "Minjun (민준)");
  assert.deepEqual(await hearers(), ["Minjun"]);
  const open = await use("change_memory", { ...change, only_for: null });
  assert.equal("only_for" in open, false);
  assert.deepEqual(await hearers(), ["Minjun", "Seoyeon"]);

  // 비밀이 섞인 기억을 합치면, 이제 누가 들어도 되는지 정해 줘야 해요.
  const merged = {
    friend: "Victor",
    about: "Minjun",
    what: "Seoyeon booked a hall for Minjun's surprise party.",
    replaces: [added[1].id],
  };
  await assert.rejects(use("add_memory", merged), /only_for/);
  await use("add_memory", { ...merged, only_for: "Seoyeon" });

  // Victor는 아직 서연의 비밀로 알고 있어요. 서연이 빠져도 민준에게 열리지 않아요.
  await use("remove_person", { person: "Seoyeon" });
  const left = await use("list_memories", { friend: "Victor" });
  assert.deepEqual(
    left.map((one: { what: string }) => one.what),
    ["Minjun got a new desk."],
  );
});

test("비밀로 바뀐 일은, 바뀌었다는 것까지 다른 사람에게 해도 되는 이야기에서 빠져요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  await use("add_person", seoyeon);
  const friend = "Emma";
  const [job] = await use("add_memory", { friend, about: "Minjun", what: "Minjun is at a bank." });
  const what = "Minjun is leaving the bank.";
  await use("add_memory", {
    friend,
    about: "Minjun",
    what,
    only_for: "Minjun",
    replaces: [job.id],
  });
  const tell = (to_tell: string) => use("list_memories", { to_tell, include_outdated: true });
  assert.deepEqual(await tell("Seoyeon"), []);
  const [left, ...rest] = await tell("Minjun");
  assert.deepEqual([left.what, rest], [what, []]);
});

test("부르는 이름이 바뀌면 친구가 읽을 글에서도 바뀌어요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", { ...minjun, goes_by: "Min" });
  await use("add_person", { ...seoyeon, about: "Lives near Min." });
  await use("set_relationship", { one: "Min", other: "Seoyeon", description: "Min's cousin" });
  await use("add_memory", {
    about: "Seoyeon",
    what: "Seoyeon, Ji-Min and Min saw Minho at Min-ji's.",
  });
  const at = tomorrow();
  const plan = { friend: "Emma", person: "Min", at, reason: "You want to hear Min's news." };
  const { call } = await use("plan_call", plan);
  // 받지 못한 전화는 다시 걸려 왔을 때 왜 걸었는지 떠올려요.
  const { friendId, personId, reason } = await callWithId(db, call);
  const missed = await addCall(db, {
    friendId,
    personId,
    reason,
    direction: "to person",
    status: "missed",
  });
  await use("write_news", {
    friend: "Victor",
    news: [
      { topic: "Min's soup", since: at.slice(0, 10), what: "I made the soup Min told me about." },
    ],
  });
  await use("change_person", { person: "Min", goes_by: "MJ" });

  for (const { what } of await use("list_memories")) {
    assert.equal(what, "Seoyeon, Ji-Min and MJ saw Minho at Min-ji's.");
  }
  for (const id of [call, missed.id]) {
    assert.equal((await use("get_call", { call: id })).reason, "You want to hear MJ's news.");
  }
  const { people } = await use("get_group");
  assert.equal(people[1].about, "Lives near MJ.");
  assert.deepEqual(people[1].relationships, { "MJ (민준)": "MJ's cousin" });
  const { news } = await use("get_friend", { friend: "Victor", include_upcoming: true });
  const soup = news.find(({ topic }: { topic: string }) => topic === "MJ's soup");
  assert.equal(soup.what, "I made the soup MJ told me about.");

  await use("change_friend", { friend: "Victor", name: "Vic" });
  const cards = (await friendsIn(db, group.id)).map(({ card }) => card).join("\n");
  assert.match(cards, /^You are Vic /m);
  assert.doesNotMatch(cards, /Victor/);
});

test("이름을 바꿀 때 성을 붙여 부르는 다른 사람이나 다른 그룹 사람의 이름은 그대로 둬요", async () => {
  const [{ use }, theirs] = [
    await hostOf((await newGroup()).key),
    await hostOf((await newGroup()).key),
  ];
  const cat = { about: "Minjun", what: "Minjun has a cat." };
  for (const one of [use, theirs.use]) {
    await one("add_person", minjun);
    await one("add_memory", cat);
  }
  const others = ["Minjun K", "Kim Minjun", "Minjun K. Jr"];
  for (const [index, goes_by] of others.entries()) {
    await use("add_person", { ...seoyeon, name: goes_by, goes_by, phone: `010-0000-001${index}` });
  }
  await use("change_friend", { friend: "Victor", name: "Minjun Park" });
  const seen = (name: string) =>
    `Minjun K saw Kim Minjun, ${name}, Minjun Park and Minjun K. Jr. ${name} Kay left with ${name}.`;
  await use("add_memory", { friend: "Emma", about: "Minjun", what: seen("Minjun") });
  await use("change_person", { person: "Minjun", goes_by: " Minjun L " });
  const known = async (one: typeof use) =>
    (await one("list_memories", { friend: "Emma" })).map(({ what }: { what: string }) => what);
  assert.deepEqual(await known(use), ["Minjun L has a cat.", seen("Minjun L")]);
  assert.deepEqual(await known(theirs.use), [cat.what]);

  // 친구가 읽는 이름이라, 사람처럼 친구도 영어 글자로만 지어요.
  for (const name of ["빅터", "V*", "Vic\\1"]) {
    await assert.rejects(use("change_friend", { friend: "Emma", name }), /영어 글자로/);
  }
});

test("바뀐 사실은 두 친구의 낡은 기억을 한 번에 대신해요", async () => {
  const { group, key } = await newGroup();
  const { use } = await hostOf(key);
  await use("add_person", minjun);
  const hurt = { about: "Minjun", what: "Minjun sprained an ankle." };
  const today = localDate(new Date(), "Asia/Seoul");
  const old = await use("add_memory", { ...hurt, on: today });
  const [{ happening }] = (await use("get_overview")).people;
  assert.deepEqual(happening, [{ on: today, what: hurt.what, known_by: ["Emma", "Victor"] }]);
  const [heard] = old;
  const [emma] = await friendsIn(db, group.id);
  await changeMemory(db, emma?.id ?? "", heard.id, { isOver: true });
  const [{ happening: stillOpen }] = (await use("get_overview")).people;
  assert.deepEqual(stillOpen[0].known_by, ["Victor"]);
  const replaces = old.map(({ id }: { id: string }) => id);
  const healed = { about: "Minjun", what: "Minjun's ankle is fine again." };
  const unknown = { ...healed, replaces: [...replaces, crypto.randomUUID()] };
  await assert.rejects(use("add_memory", unknown), /그런 기억이 없어요/);
  const known = async (friend: string) =>
    (await use("list_memories", { friend })).map(({ what }: { what: string }) => what);
  assert.deepEqual(await known("Emma"), [hurt.what]);
  await use("add_memory", { ...healed, replaces });
  assert.deepEqual([await known("Emma"), await known("Victor")], [[healed.what], [healed.what]]);
});

test("넣은 표현은 스스로 말하게 될 때까지, 물어본 지 오래된 것부터 기다리는 것으로 보여요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  const says = ["I got my second wind.", "Is there a cover charge?"];
  const expressions = says.map((say) => ({ say, meaning: "뜻", example: say }));
  assert.deepEqual(await use("add_expressions", { person: "Minjun", expressions }), {
    added: says,
  });
  const waiting = async () =>
    (await use("get_learning", { person: "Minjun" })).expressions.waiting as string[];
  const answer = (say: string, result: string) =>
    use("record_practice", { person: "Minjun", results: [{ say, result }] });
  assert.deepEqual(await waiting(), says);
  await answer("I got my second wind.", "forgot");
  assert.deepEqual(await waiting(), says.toReversed());
  await answer("Is there a cover charge?", "recalled");
  assert.deepEqual(await waiting(), ["I got my second wind."]);
});

test("이미 있는 표현은 또 넣지 않고, 모두의 표현을 한 사람 때문에 빼지 않아요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  await use("add_person", seoyeon);
  const [say, base] = ["I got my second wind.", "It depends on …"];
  const written = (one: string, meaning = "뜻") => ({ say: one, meaning, example: one });
  await use("add_expressions", { expressions: [written(say)] });
  const again = [
    written("i got my second wind"),
    written("it depends on"),
    written("running late"),
    written("Running late!"),
    written("run out of …"),
    written("… ran out of …"),
    written("can’t stand …"),
    written("couldn’t help laughing"),
    written("had second thoughts"),
    written("have second thoughts"),
    written("be swamped"),
    written("deal with it"),
    written("look forward to …ing"),
    written("I'm up for it"),
  ];
  assert.deepEqual(await use("add_expressions", { person: "Minjun", expressions: again }), {
    added: [],
    already_there: [
      say,
      base,
      "I'm running late",
      "I'm running late",
      "I ran out of …",
      "I ran out of …",
      "I can't stand …",
      "I couldn't help …ing",
      "I had second thoughts",
      "I had second thoughts",
      "I'm swamped",
      "deal with …",
      "I'm looking forward to …",
      "I'm up for …",
    ],
  });
  const longer = "It depends on how you look at it.";
  assert.deepEqual(await use("add_expressions", { expressions: [written(longer)] }), {
    added: [longer],
  });
  await use("remove_expression", { say: longer });
  const reworded = await use("add_expressions", { expressions: [written(`${say}!`, "새 뜻")] });
  assert.deepEqual(reworded, { added: [say] });

  const person = "Minjun";
  await assert.rejects(use("remove_expression", { person, say }), /그룹 모두에게/);
  assert.deepEqual((await use("get_learning", { person })).expressions.waiting, [say]);

  // 골라 둔 표현을 그새 뺐으면, 다른 표현을 골라서 걸어요.
  const { call } = await use("plan_call", {
    friend: "Emma",
    person,
    at: tomorrow(),
    reason: "You miss Minjun.",
    expressions: [say],
  });
  await use("remove_expression", { say });
  for (const person of ["Minjun", "Seoyeon"]) {
    assert.deepEqual((await use("get_learning", { person })).expressions.waiting, []);
  }
  await assert.rejects(use("remove_expression", { say: base }), /기본 표현/);
  const { phrases } = await prepare(db, await callWithId(db, call));
  assert.ok(phrases.length > 0);
});

test("생김새만 비슷한 표현을 한꺼번에 넣어도 하나가 다른 하나를 덮지 않아요", async () => {
  const { use } = await hostOf((await newGroup()).key);
  await use("add_person", minjun);
  const says = [
    "have … to do with …",
    "have nothing to do with …",
    "I mean it",
    "I mean …",
    "so … that …",
    "so that …",
    "make … out of …",
    "make a big deal out of …",
  ];
  const expressions = says.map((say) => ({ say, meaning: `${say}의 뜻`, example: say }));
  assert.deepEqual(await use("add_expressions", { person: "Minjun", expressions }), {
    added: says,
  });
  const { waiting } = (await use("get_learning", { person: "Minjun" })).expressions;
  assert.deepEqual(waiting.toSorted(), says.toSorted());
});

test("통화에 붙은 긴 이름을 알면 누구나 숫자만 볼 수 있어요", async () => {
  const { group, key } = await newGroup();
  await (await hostOf(key)).use("add_person", minjun);
  const [emma] = await friendsIn(db, group.id);
  const [person] = await peopleIn(db, group.id);
  assert.ok(emma && person);
  const call = await addCall(db, {
    friendId: emma.id,
    personId: person.id,
    direction: "to person",
    status: "ringing",
  });
  const endedAt = new Date();
  await changeCall(db, call.id, {
    status: "finished",
    providerCallId: "CA-example",
    pickedUpAt: new Date(endedAt.getTime() - 60_000),
    endedAt,
    transcript: [
      { who: "friend", text: "How was your day?" },
      { who: "user", text: "It was good, but 너무 피곤해." },
    ],
  });
  const numbers = (id = "CA-example") => fetch(new URL(`/numbers/${id}`, url));
  assert.equal((await numbers("CA-other")).status, 404);
  assert.equal((await numbers()).status, 404);

  await reviewCall(db, new PretendClerk(), call.id);
  // 본인이 적은 등급은 통화에서 드러난 수준이 아니라서, 남에게 보여 주는 숫자에는 넣지 않아요.
  await noteLevel(db, person.id, { from: "guess", value: 5, at: new Date(0) });
  const seen = { friend: "Emma", words: 4 };
  assert.deepEqual(await (await numbers()).json(), { ...seen, level: null });

  const clue: Clue = { from: "call", value: 3, words: 200, at: endedAt };
  await addClue(db, person.id, clue, call.id);
  assert.deepEqual(await (await numbers()).json(), { ...seen, level: follow([clue])[0] });
});

test("다른 그룹의 것은 id를 알아도 보거나 고칠 수 없어요", async () => {
  const [mine, theirs] = [
    await hostOf((await newGroup()).key),
    await hostOf((await newGroup()).key),
  ];
  await mine.use("add_person", minjun);
  const { call } = await mine.use("plan_call", {
    friend: "Emma",
    person: "Minjun",
    at: tomorrow(),
    reason: "To say hi.",
  });
  const [memory] = await mine.use("add_memory", {
    friend: "Emma",
    about: "Minjun",
    what: "Minjun moved.",
  });
  await assert.rejects(theirs.use("get_call", { call }), /그런 통화가 없어요/);
  await assert.rejects(theirs.use("cancel_call", { call }), /그런 통화가 없어요/);
  const { id } = memory;
  await assert.rejects(theirs.use("change_memory", { friend: "Emma", id, what: "x" }), /없어요/);
  await assert.rejects(theirs.use("remove_memory", { friend: "Emma", id }), /없어요/);
  await assert.rejects(theirs.use("get_learning", { person: "Minjun" }), /그룹에 없는/);
  assert.deepEqual((await theirs.use("get_overview")).people, []);

  await mine.use("remove_person", { person: "Minjun" });
  assert.deepEqual(await mine.use("list_calls"), []);
  assert.deepEqual(await mine.use("list_memories", { friend: "Emma" }), []);
});
