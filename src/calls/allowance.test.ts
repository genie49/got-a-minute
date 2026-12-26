import assert from "node:assert/strict";
import { after, test } from "node:test";
import { pretendDatabase } from "../database/pretend.ts";
import { addFriend, type Friend } from "../group/friends.ts";
import { changeGroup, createGroup, type Group } from "../group/groups.ts";
import { localDate } from "../group/local-time.ts";
import { addPerson, changePerson, type Person } from "../group/people.ts";
import { Refusal } from "../refusal.ts";
import { minutesUsed, whyNotCall, whyNotPlan } from "./allowance.ts";
import { addCall, changeCall } from "./calls.ts";

const db = await pretendDatabase();
after(() => db.close());

/** 서울은 오후 3시예요. */
const NOW = new Date("2026-12-25T06:00:00Z");
const minutes = (count: number, from = NOW) => new Date(from.getTime() + count * 60_000);
const days = (count: number) => minutes(count * 24 * 60);

let phones = 0;
async function example(): Promise<{ group: Group; person: Person; friend: Friend }> {
  const { group } = await createGroup(db, "모임");
  phones += 1;
  const person = await addPerson(db, group.id, {
    name: "민호",
    goesBy: "Minho",
    phone: `010-1234-${String(phones).padStart(4, "0")}`,
  });
  const friend = await addFriend(db, group.id, {
    name: "Maisie",
    gender: "woman",
    voiceId: "voice-example",
    card: "",
    phone: null,
  });
  return { group, person, friend };
}

async function talked(friend: Friend, person: Person, at: Date, lengthInMinutes: number) {
  const call = await addCall(
    db,
    { friendId: friend.id, personId: person.id, direction: "to person", status: "ringing" },
    at,
  );
  return changeCall(db, call.id, {
    status: "finished",
    pickedUpAt: at,
    endedAt: minutes(lengthInMinutes, at),
  });
}

test("걸어도 되는 때면 막지 않아요", async () => {
  const { group, person } = await example();
  assert.equal(await whyNotCall(db, group, person, NOW), undefined);
});

test("정한 시간 밖이면 그룹의 시간대로 보고 막아요", async () => {
  const { group, person } = await example();
  const late = new Date("2026-12-25T12:00:00Z");
  const refusal = await whyNotCall(db, group, person, late);
  assert.match(refusal?.message ?? "", /21:00/);
  const inLondon = await changeGroup(db, group.id, { timezone: "Europe/London" });
  assert.equal(await whyNotCall(db, inLondon, person, late), undefined);
});

test("하루에 거는 횟수를 넘기지 않고, 자정이 지나면 다시 걸 수 있어요", async () => {
  const { group, person, friend } = await example();
  await talked(friend, person, minutes(-120), 5);
  assert.equal(await whyNotCall(db, group, person, NOW), undefined);
  await talked(friend, person, minutes(-60), 5);
  assert.match((await whyNotCall(db, group, person, NOW))?.message ?? "", /2번/);
  assert.equal(await whyNotCall(db, group, person, days(1)), undefined);
});

test("한 달에 거는 시간을 넘기지 않아요", async () => {
  const { group, person, friend } = await example();
  const small = await changeGroup(db, group.id, { monthlyMinutes: 12 });
  await talked(friend, person, days(-3), 7);
  assert.equal(await whyNotCall(db, small, person, NOW), undefined);
  await talked(friend, person, days(-2), 5);
  assert.match((await whyNotCall(db, small, person, NOW))?.message ?? "", /12분/);
  assert.equal(await whyNotCall(db, small, person, days(10)), undefined);
});

test("서버가 꺼져서 끊긴 통화는 하루 횟수에는 안 들어가도 쓴 시간에는 들어가요", async () => {
  const { group, person, friend } = await example();
  const onceADay = await changeGroup(db, group.id, { callsPerDay: 1 });
  const call = await talked(friend, person, minutes(-60), 5);
  assert.ok(call && (await whyNotCall(db, onceADay, person, NOW)));
  await changeCall(db, call.id, { status: "failed" });
  assert.equal(await whyNotCall(db, onceADay, person, NOW), undefined);
  assert.equal(await minutesUsed(db, group, NOW), 5);
});

test("통화하는 동안에도 지금까지 쓴 시간만 세서, 다른 날 전화를 예약할 수 있어요", async () => {
  const { group, person, friend } = await example();
  const call = await addCall(
    db,
    { friendId: friend.id, personId: person.id, direction: "to person", status: "ringing" },
    minutes(-4),
  );
  await changeCall(db, call.id, { status: "talking", pickedUpAt: minutes(-4) });
  assert.equal(await minutesUsed(db, group, NOW), 4);
  assert.equal(await whyNotPlan(db, group, person, days(1), { now: NOW }), undefined);
});

test("쉬기로 한 날에는 걸지 않고, 지나면 다시 걸어요", async () => {
  const { group, person } = await example();
  const day = (count: number) => localDate(days(count), group.timezone);
  const why = async (resting: Person, at: Date) =>
    (await whyNotCall(db, group, resting, at))?.message ?? "";
  const twoDays = { from: day(1), until: day(2) };
  const resting = await changePerson(db, person, { noCalls: twoDays });
  assert.deepEqual(resting.noCalls, twoDays);
  assert.equal(await why(resting, NOW), "");
  assert.match(await why(resting, days(1)), new RegExp(`${day(2)}까지`));
  assert.match(await why(resting, days(2)), /쉬기/);
  assert.equal(await why(resting, days(3)), "");
  const forNow = await changePerson(db, person, { noCalls: { from: day(0), until: null } });
  assert.match(await why(forNow, days(30)), /따로 말할 때까지/);
  assert.equal(await why(await changePerson(db, person, { noCalls: null }), NOW), "");
});

test("예약은 그날 걸었거나 걸기로 한 전화를 모두 세고, 때를 바꾸는 전화는 빼고 세요", async () => {
  const { group, person, friend } = await example();
  await talked(friend, person, minutes(-60), 5);
  const at = minutes(120);
  assert.equal(await whyNotPlan(db, group, person, at, { now: NOW }), undefined);
  const planned = await addCall(db, {
    friendId: friend.id,
    personId: person.id,
    direction: "to person",
    status: "planned",
    plannedFor: at,
  });
  const again = minutes(180);
  assert.match((await whyNotPlan(db, group, person, again, { now: NOW }))?.message ?? "", /2번/);
  const moving = { now: NOW, moving: planned.id };
  assert.equal(await whyNotPlan(db, group, person, again, moving), undefined);
  assert.equal(await whyNotPlan(db, group, person, days(1), { now: NOW }), undefined);
  assert.match(
    (await whyNotPlan(db, group, person, minutes(-1), { now: NOW }))?.message ?? "",
    /지난/,
  );
});

test("한 친구가 동시에 두 통을 하지 못하게 데이터베이스가 막아요", async () => {
  const { person, friend } = await example();
  const call = { friendId: friend.id, personId: person.id, status: "ringing" } as const;
  await addCall(db, { ...call, direction: "to person" });
  await assert.rejects(addCall(db, { ...call, direction: "to friend" }), Refusal);
});
