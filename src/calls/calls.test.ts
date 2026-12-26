import assert from "node:assert/strict";
import { after, test } from "node:test";
import { pretendDatabase } from "../database/pretend.ts";
import { addStarterFriends } from "../friends/starters.ts";
import { createGroup } from "../group/groups.ts";
import { addPerson } from "../group/people.ts";
import {
  addCall,
  callWithId,
  cancelDue,
  changeCall,
  changePlanned,
  claim,
  type Direction,
  historyOf,
} from "./calls.ts";

const db = await pretendDatabase();
after(() => db.close());

async function twoFriends() {
  const { group } = await createGroup(db, "친구들");
  const [friend] = await addStarterFriends(db, group.id, "2026-01-05");
  const phone = "010-1234-5678";
  const person = await addPerson(db, group.id, { name: "민준", goesBy: "Minjun", phone });
  assert.ok(friend);
  return { friendId: friend.id, personId: person.id };
}

test("막 걸려던 참에 뒤로 미룬 전화는 걸지도 취소하지도 않고, 걸기 시작한 전화는 취소하지 않는다", async () => {
  const [noon, evening] = [new Date("2026-01-10T03:00:00Z"), new Date("2026-01-10T10:00:00Z")];
  const planned = { direction: "to person", status: "planned", plannedFor: noon } as const;
  const { id } = await addCall(db, { ...(await twoFriends()), ...planned });
  await changePlanned(db, id, { plannedFor: evening });
  assert.equal(await claim(db, id, noon), undefined);
  await cancelDue(db, id, "제때 걸지 못했어요.", noon);
  assert.equal((await claim(db, id, evening))?.status, "ringing");
  await cancelDue(db, id, "제때 걸지 못했어요.", evening);
  assert.equal((await callWithId(db, id)).status, "ringing");
});

test("받자마자 끊은 전화는 나눈 통화로 치지 않고, 왜 걸었는지 다음 통화까지 남긴다", async () => {
  const between = await twoFriends();
  const on = (day: number) => new Date(`2026-01-${10 + day}T10:00:00Z`);
  const called = async (direction: Direction, day: number, seconds: number, reason = "") => {
    const call = await addCall(db, { ...between, direction, status: "ringing", reason }, on(day));
    const endedAt = new Date(on(day).getTime() + seconds * 1000);
    const talked = { status: "finished" as const, pickedUpAt: on(day), endedAt };
    await changeCall(db, call.id, seconds > 0 ? talked : { status: "missed", endedAt });
    const next = { ...between, id: "00000000-0000-0000-0000-000000000000" };
    return historyOf(db, next);
  };

  const talkedOnce = { lastTalkedAt: on(0), timesTalked: 1 };
  assert.deepEqual(await called("to person", 0, 300, "Hi."), { ...talkedOnce, missed: null });
  const cutShort = { at: on(1), reason: "The cat had kittens.", wasPickedUp: true };
  assert.deepEqual(await called("to person", 1, 12, cutShort.reason), {
    ...talkedOnce,
    missed: cutShort,
  });
  assert.deepEqual(await called("to friend", 2, 5), { ...talkedOnce, missed: cutShort });
  assert.deepEqual(await called("to person", 3, 0, "Kittens again."), {
    ...talkedOnce,
    missed: { at: on(3), reason: "Kittens again.", wasPickedUp: false },
  });
  assert.deepEqual(await called("to friend", 4, 60), {
    lastTalkedAt: on(4),
    timesTalked: 2,
    missed: null,
  });
});
