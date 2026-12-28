import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import { setTimeout as later, setImmediate as soon } from "node:timers/promises";
import type { QueryResultRow } from "pg";
import type { Database } from "../database/database.ts";
import { pretendDatabase } from "../database/pretend.ts";
import { addStarterFriends } from "../friends/starters.ts";
import { changeFriend, type Friend } from "../group/friends.ts";
import { changeGroup, createGroup, type Group } from "../group/groups.ts";
import { addPerson, changePerson, type Person, personWithId } from "../group/people.ts";
import { syncCatalogue } from "../learning/expressions.ts";
import { Refusal } from "../refusal.ts";
import { PretendClerk } from "../review/pretend.ts";
import { whyNotCall } from "./allowance.ts";
import { addCall, type Call, callsIn, callWithId, changeCall, changePlanned } from "./calls.ts";
import { PretendPhone, PretendSenses } from "./pretend.ts";
import { Switchboard } from "./switchboard.ts";

let db: Database;
let group: Group;
let emma: Friend;
let victor: Friend;
let minjun: Person;
let phones: Map<string, PretendPhone>;
let senses: PretendSenses[];
let board: Switchboard;
let clerk: PretendClerk;
let answer: (heard: string) => string;
let voiceIs: "fine" | "broken" | "slow";
/** 이 글이 든 SQL을 한 번 실패하게 해요. */
let failsOnce: RegExp | undefined;
const shaky = (): Database => ({
  ...db,
  query(sql, values) {
    if (!failsOnce?.test(sql)) return db.query(sql, values);
    failsOnce = undefined;
    return Promise.reject(new Error("Connection terminated unexpectedly"));
  },
});

before(async () => {
  // Node 22의 테스트 러너는 바쁠 때, 테스트가 찍은 한글을 테스트 결과로 잘못 읽고 실패해요.
  mock.method(console, "log", () => {});
  mock.method(console, "error", () => {});
  db = await pretendDatabase();
  await syncCatalogue(db);
  const created = await createGroup(db, "친구들");
  // 테스트를 언제 돌려도 걸 수 있는 시간이게 해요.
  group = await changeGroup(db, created.group.id, {
    callsFrom: "00:00",
    callsUntil: "24:00",
    callsPerDay: 10,
  });
  const friends = await addStarterFriends(db, group.id, "2026-01-05");
  const withPhones = friends.map((friend, index) =>
    changeFriend(db, friend, { phone: `010-0000-000${index}` }),
  );
  [emma, victor] = (await Promise.all(withPhones)) as [Friend, Friend];
  minjun = await addPerson(db, group.id, {
    name: "민준",
    goesBy: "Minjun",
    phone: "010-1234-5678",
  });
});
after(() => db.close());

beforeEach(async () => {
  await db.query("delete from calls");
  phones = new Map();
  senses = [];
  answer = () => "Hey, what's up?";
  voiceIs = "fine";
  failsOnce = undefined;
  clerk = new PretendClerk();
  board = new Switchboard({
    db: shaky(),
    clerk,
    turnOnPhone: (number, onRing) => {
      const phone = new PretendPhone(onRing);
      phones.set(number, phone);
      return phone;
    },
    sensesFor: () => {
      const one = new PretendSenses((heard) => answer(heard));
      if (voiceIs === "broken") {
        one.voice.speak = () => {
          throw new Error("목소리가 고장 났어요.");
        };
      }
      if (voiceIs === "slow") {
        one.voice.speak = async function* () {
          await new Promise(() => {});
        };
      }
      senses.push(one);
      return one;
    },
  });
  await board.open();
});

const phoneOf = (friend: Friend) => phones.get(friend.phone ?? "") as PretendPhone;
type Maybe<Found> = Found | undefined | null | false;
async function until<Found>(find: () => Maybe<Found> | Promise<Maybe<Found>>): Promise<Found> {
  for (let tries = 0; tries < 300; tries += 1) {
    const found = await find();
    if (found) return found;
    await later(10);
  }
  throw new Error("기다리던 일이 일어나지 않았어요.");
}
const plan = (friend: Friend, plannedFor: Date, reason = "") =>
  addCall(db, {
    friendId: friend.id,
    personId: minjun.id,
    direction: "to person",
    status: "planned",
    plannedFor,
    reason,
  });
const minutesAgo = (count: number) => new Date(Date.now() - count * 60_000);
const now = (call: Call) => callWithId(db, call.id);
const ended = (call: Call) =>
  until(async () => {
    const latest = await now(call);
    return latest.endedAt && latest;
  });

test("예약한 때가 되면 걸고, 이야기한 것을 남기고 되짚어요", async () => {
  const call = await plan(emma, minutesAgo(1), "Ask how the interview went.");
  await board.tick();
  const { to, line } = await until(() => phoneOf(emma).dialed[0]);
  assert.equal(to, minjun.phone);
  line.pickUp();
  await until(() => senses[0]?.asked.length);
  await later(1400);
  assert.equal((await now(call)).status, "talking");
  line.hangUp();
  await board.close();

  const done = await now(call);
  assert.equal(done.status, "finished");
  assert.equal(done.endedBecause, "user hung up");
  assert.deepEqual(done.transcript?.at(-1)?.who, "friend");
  assert.match(done.briefing ?? "", /Ask how the interview went\./);
  assert.ok(done.review);
  assert.ok(senses[0]?.isClosed);
});

test("녹음해도 된다고 한 사람의 전화만 녹음해 달라고 해요", async () => {
  for (const [index, isRecorded] of [false, true].entries()) {
    if (isRecorded) await changePerson(db, minjun, { isRecorded });
    const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
    const dialed = await until(() => phoneOf(emma).dialed[index]);
    assert.equal(dialed.isRecorded, isRecorded);
    dialed.line.hangUp();
    await ended(call);
  }
  await changePerson(db, minjun, { isRecorded: false });
  await board.close();
});

test("천천히 말해 달라고 하면 그 통화부터 느려지고, 다음 통화에도 남아요", async () => {
  const call = await plan(emma, minutesAgo(1));
  await board.tick();
  const { line } = await until(() => phoneOf(emma).dialed[0]);
  line.pickUp();
  await until(() => senses[0]?.asked.length);
  await later(1400);
  line.makeSound();
  senses[0]?.hears("Can you slow down, please?");
  const asked = await until(() => senses[0]?.asked.find((heard) => heard.includes("slow down")));
  assert.match(asked, /talking slower now/);
  line.hangUp();
  await board.close();
  assert.equal((await now(call)).status, "finished");
  assert.equal((await personWithId(db, minjun.id)).talkSpeed, 65);
  await changePerson(db, minjun, { talkSpeed: 75 });
});

test("받지 않은 전화는 부재중으로 남고, 다시 걸려 오면 왜 걸었는지 알아요", async () => {
  const call = await board.callNow(group, {
    friend: emma,
    person: minjun,
    reason: "Tell them about the cat.",
  });
  (await until(() => phoneOf(emma).dialed[0])).line.hangUp();
  assert.equal((await ended(call)).status, "missed");

  phoneOf(emma).ring("+821012345678");
  const line = await until(() => phoneOf(emma).answered[0]);
  line.pickUp();
  await later(100);
  line.hangUp();
  await board.close();
  const [back] = await callsIn(db, group.id);
  assert.equal(back?.direction, "to friend");
  assert.match(back?.briefing ?? "", /calling you back[\s\S]+Tell them about the cat\./);
});

test("모르는 사람의 전화는 받지 않고, 통화 중에 온 전화는 거절해요", async () => {
  phoneOf(emma).ring("+821000009999");
  phoneOf(emma).ring(null);
  await until(() => phoneOf(emma).answers.length === 2);
  assert.deepEqual(phoneOf(emma).answers, ["stranger", "stranger"]);

  phoneOf(emma).ring(minjun.phone);
  const line = await until(() => phoneOf(emma).answered[0]);
  phoneOf(victor).ring(minjun.phone);
  await until(() => phoneOf(victor).answers.length);
  assert.deepEqual(phoneOf(victor).answers, ["busy"]);
  const request = { friend: victor, person: minjun, reason: "" };
  await assert.rejects(board.callNow(group, request), Refusal);
  line.hangUp();
  await board.close();
});

test("목소리가 나오지 않으면 전화를 걸지 않아요", async () => {
  voiceIs = "broken";
  const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  const done = await ended(call);
  assert.equal(done.status, "failed");
  assert.match(done.endedBecause ?? "", /목소리/);
  assert.equal(phoneOf(emma).dialed.length, 0);
  await board.close();
});

test("받아 놓고 한마디도 없으면 받지 않은 전화로, 이야기하다 조용해졌으면 나눈 전화로 남겨요", async (t) => {
  // 대화는 이 시계로 침묵을 재요. 백 배 빠르게 가게 해요.
  const clock = performance.now.bind(performance);
  const from = clock();
  t.mock.method(performance, "now", () => from + (clock() - from) * 100);
  for (const [index, words] of [undefined, "Hi, I am on the bus."].entries()) {
    const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
    const { line } = await until(() => phoneOf(emma).dialed[index]);
    line.pickUp();
    if (words) {
      line.makeSound();
      senses[index]?.hears(words);
    }
    const done = await ended(call);
    const status = words ? "finished" : "missed";
    assert.deepEqual([done.status, done.endedBecause], [status, "nobody answers"]);
  }
  await board.close();
});

test("음성사서함으로 넘어가면 말하지 않고 끊어요", async () => {
  const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  const { line } = await until(() => phoneOf(emma).dialed[0]);
  line.pickUp();
  senses[0]?.hears("연결이 되지 않아 삐 소리 후 소리샘으로 연결됩니다.");
  await board.close();
  assert.ok(line.hasEnded);
  const done = await now(call);
  assert.deepEqual([done.status, done.endedBecause], ["missed", "voicemail"]);
});

test("통화 중이면 예약을 미루고, 너무 늦은 예약은 걸지 않고 취소해요", async () => {
  const late = await plan(victor, minutesAgo(40));
  const soon = await plan(victor, minutesAgo(1));
  phoneOf(emma).ring(minjun.phone);
  const line = await until(() => phoneOf(emma).answered[0]);
  await board.tick();
  assert.equal((await now(late)).status, "cancelled");
  assert.equal((await now(soon)).status, "planned");
  line.hangUp();
  const [first] = await callsIn(db, group.id, { friendId: emma.id });
  assert.ok(first && (await ended(first)));
  await board.tick();
  (await until(() => phoneOf(victor).dialed[0])).line.hangUp();
  assert.equal((await ended(soon)).status, "missed");
  await board.close();
});

test("늦어서 취소하려던 참에 호스트가 뒤로 미룬 전화는 그대로 둬요", async () => {
  const late = await plan(victor, minutesAgo(40));
  const tonight = new Date(Date.now() + 3_600_000);
  board = new Switchboard({
    db: {
      ...db,
      async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
        const rows = await db.query<Row>(sql, values);
        if (sql.startsWith("select") && sql.includes("planned_for <=")) {
          await changePlanned(db, late.id, { plannedFor: tonight });
        }
        return rows;
      },
    },
    clerk,
    turnOnPhone: (_, onRing) => new PretendPhone(onRing),
    sensesFor: () => new PretendSenses(answer),
  });
  await board.open();
  await board.tick();
  const left = await now(late);
  assert.deepEqual([left.status, left.plannedFor], ["planned", tonight]);
  await board.close();
});

test("호스트가 통화를 끊을 수 있고, 갑자기 꺼진 서버의 통화는 대신 끝내요", async () => {
  const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  await until(() => phoneOf(emma).dialed[0]);
  assert.ok(board.hangUp(call.id));
  assert.equal((await ended(call)).status, "cancelled");
  assert.ok(!board.hangUp(call.id));

  const lost = await addCall(db, {
    friendId: emma.id,
    personId: minjun.id,
    direction: "to person",
    status: "ringing",
  });
  await board.tick();
  assert.equal((await now(lost)).status, "ringing");
  await db.query("update calls set alive_at = now() - interval '2 minutes' where id = $1", [
    lost.id,
  ]);
  await board.tick();
  assert.equal((await now(lost)).status, "failed");
  await board.close();
});

test("서버를 끌 때는 하고 있는 통화가 끝나기를 기다려요", async () => {
  await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  const { line } = await until(() => phoneOf(emma).dialed[0]);
  line.pickUp();
  let isClosed = false;
  const closing = board.close().then(() => {
    isClosed = true;
  });
  await later(200);
  assert.ok(!isClosed);
  assert.ok(!phoneOf(emma).isOn);
  line.hangUp();
  await closing;
});

test("서버를 끌 때는 울리던 전화를 끊어 달라는 부탁이 닿기를 기다려요", async () => {
  const reached = Promise.withResolvers<void>();
  phoneOf(emma).hangingUp = reached.promise;
  await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  await until(() => phoneOf(emma).dialed[0]);
  let isClosed = false;
  const closing = board.close().then(() => {
    isClosed = true;
  });
  await later(100);
  assert.ok(!isClosed);
  reached.resolve();
  await closing;
});

test("예약을 살피던 중에 서버를 끄면 마저 살피고 꺼요", async (t) => {
  mock.timers.enable({ apis: ["setInterval"] });
  t.after(() => mock.timers.reset());
  const looking = Promise.withResolvers<void>();
  board = new Switchboard({
    db: {
      ...db,
      async query(sql, values) {
        if (sql.includes("planned_for <=")) await looking.promise;
        return db.query(sql, values);
      },
    },
    clerk,
    turnOnPhone: (_, onRing) => new PretendPhone(onRing),
    sensesFor: () => new PretendSenses(answer),
  });
  await board.open();
  mock.timers.tick(15_000);
  await later(50);
  let isClosed = false;
  const closing = board.close().then(() => {
    isClosed = true;
  });
  await later(50);
  assert.ok(!isClosed);
  looking.resolve();
  await closing;
});

test("기록을 남기다 한 번 실패해도 통화를 이어 가고, 끝나면 모두 남겨요", async () => {
  const writes = [/provider_call_id = /, /picked_up_at = /, /transcript = /];
  for (const [index, write] of writes.entries()) {
    failsOnce = write;
    const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
    const { line } = await until(() => phoneOf(emma).dialed[index]);
    line.pickUp();
    await later(50);
    assert.ok(!line.hasEnded);
    line.hangUp();
    const done = await ended(call);
    assert.equal(done.status, "finished");
    assert.ok(done.providerCallId && done.pickedUpAt && done.transcript);
  }
  await board.close();
});

test("이어지지 못한 전화를 상대가 안 받은 것으로 남기지 않아요", async () => {
  const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  const { line } = await until(() => phoneOf(emma).dialed[0]);
  line.hasFailed = true;
  line.hangUp();
  const done = await ended(call);
  assert.deepEqual([done.status, done.endedBecause], ["failed", "could not connect"]);
  await board.close();
});

test("울리기 전에 취소한 전화는 하루 횟수에 넣지 않아요", async () => {
  const onceADay = { ...group, callsPerDay: 1 };
  const call = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  await until(() => board.hangUp(call.id));
  await board.close();
  const done = await now(call);
  assert.deepEqual([done.status, done.endedBecause], ["cancelled", "host hung up"]);
  assert.equal(phoneOf(emma).dialed.length, 0);
  assert.equal(await whyNotCall(db, onceADay, minjun), undefined);
  await changeCall(db, call.id, { providerCallId: "CA1" });
  assert.ok(await whyNotCall(db, onceADay, minjun));
});

test("목소리가 늦어도 걸려 온 전화는 통화 중이라고 하지 않고 받아요", async (t) => {
  voiceIs = "slow";
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  phoneOf(emma).ring(minjun.phone);
  while (!senses[0]) await soon();
  await soon();
  assert.deepEqual(phoneOf(emma).answers, []);
  mock.timers.tick(7000);
  while (!phoneOf(emma).answered[0]) await soon();
  phoneOf(emma).answered[0]?.hangUp();
  await board.close();
});

test("친구가 받기 전에 끊고 바로 다시 걸어도 통화 중이라고 하지 않아요", async () => {
  voiceIs = "slow";
  const { giveUp } = phoneOf(emma).ring(minjun.phone);
  await until(() => senses[0]);
  giveUp();
  const [first] = await callsIn(db, group.id);
  assert.ok(first && (await ended(first)).status === "missed");
  voiceIs = "fine";
  phoneOf(emma).ring(minjun.phone);
  (await until(() => phoneOf(emma).answered[0])).hangUp();
  assert.deepEqual(phoneOf(emma).answers, ["accepted"]);
  await board.close();
});

test("전화 연결이 끊겨 있으면 예약을 그대로 뒀다가, 이어지면 걸어요", async () => {
  const call = await plan(emma, minutesAgo(1));
  phoneOf(emma).isConnected = false;
  await board.tick();
  assert.equal((await now(call)).status, "planned");
  phoneOf(emma).isConnected = true;
  await board.tick();
  (await until(() => phoneOf(emma).dialed[0])).line.hangUp();
  await board.close();
});

test("한 그룹에 문제가 있어도 다른 그룹의 예약은 걸어요", async () => {
  const { group: broken } = await createGroup(db, "고장 난 그룹");
  const [friend] = await addStarterFriends(db, broken.id, "2026-01-05");
  const person = await addPerson(db, broken.id, {
    name: "서연",
    goesBy: "Seoyeon",
    phone: "010-1234-0000",
  });
  await addCall(db, {
    friendId: friend?.id ?? "",
    personId: person.id,
    direction: "to person",
    status: "planned",
    plannedFor: minutesAgo(5),
  });
  await db.query("update groups set timezone = 'Mars/Base' where id = $1", [broken.id]);
  await plan(emma, minutesAgo(1));
  await board.tick();
  (await until(() => phoneOf(emma).dialed[0])).line.hangUp();
  await board.close();
});

test("서버를 끄면 울리던 전화는 끊고, 아직 걸지 않은 예약은 다음 서버가 걸게 둬요", async () => {
  const ringing = await board.callNow(group, { friend: emma, person: minjun, reason: "" });
  const { line } = await until(() => phoneOf(emma).dialed[0]);
  await board.close();
  assert.ok(line.hasEnded);
  const cut = await now(ringing);
  assert.deepEqual([cut.status, cut.endedBecause], ["failed", "server stopped"]);

  voiceIs = "slow";
  const planned = await plan(emma, minutesAgo(1));
  board = new Switchboard({
    db,
    clerk,
    turnOnPhone: (_, onRing) => new PretendPhone(onRing),
    sensesFor: () => {
      const one = new PretendSenses(answer);
      one.voice.speak = senses[0]?.voice.speak ?? one.voice.speak;
      return one;
    },
  });
  await board.open();
  await board.tick();
  assert.equal((await now(planned)).status, "ringing");
  await board.close();
  const waiting = await now(planned);
  assert.deepEqual([waiting.status, waiting.rangAt], ["planned", null]);
});

test("되짚다 실패한 통화는 점점 뜸하게 다시 되짚어요", async () => {
  const call = await addCall(db, {
    friendId: emma.id,
    personId: minjun.id,
    direction: "to person",
    status: "finished",
  });
  await changeCall(db, call.id, {
    rangAt: minutesAgo(30),
    pickedUpAt: minutesAgo(30),
    endedAt: minutesAgo(20),
    transcript: [{ who: "user", text: "I went to the park with my dog and it was cold." }],
  });
  const tries = () => clerk.forms.length / 2;
  for (const [minutes, expected] of [
    [0, 1],
    [5, 1],
    [11, 2],
    [25, 2],
    [32, 3],
  ] as const) {
    await board.tick(minutesAgo(-minutes));
    await later(50);
    await until(() => tries() >= expected);
    assert.equal(tries(), expected, `${minutes}분 뒤`);
  }
  await board.close();
});
