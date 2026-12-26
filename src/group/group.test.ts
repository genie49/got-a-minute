import assert from "node:assert/strict";
import { after, test } from "node:test";
import { pretendDatabase } from "../database/pretend.ts";
import { addFriend, changeFriend } from "./friends.ts";
import { changeGroup, createGroup, groupWithKey, renewKey } from "./groups.ts";
import {
  addPerson,
  changePerson,
  peopleIn,
  personWithPhone,
  relate,
  relationshipsIn,
  removePerson,
} from "./people.ts";

const db = await pretendDatabase();
after(() => db.close());

const friend = { voiceId: "voice-example", card: "You are…", phone: null };

test("그룹 키로만 그 그룹을 찾을 수 있어요", async () => {
  const one = await createGroup(db, "등산 모임");
  const other = await createGroup(db, "회사 동기");
  assert.equal((await groupWithKey(db, one.key))?.id, one.group.id);
  assert.equal((await groupWithKey(db, other.key))?.id, other.group.id);
  assert.equal(await groupWithKey(db, `${one.key}x`), undefined);

  const renewed = await renewKey(db, one.group.id);
  assert.equal(await groupWithKey(db, one.key), undefined);
  assert.equal((await groupWithKey(db, renewed))?.id, one.group.id);
});

test("키는 저장하지 않아요", async () => {
  const { key } = await createGroup(db, "비밀 모임");
  const rows = await db.query("select * from groups");
  assert.ok(!JSON.stringify(rows).includes(key));
});

test("그룹 설정은 준 것만 바뀌어요", async () => {
  const { group } = await createGroup(db, "설정 모임");
  const changed = await changeGroup(db, group.id, { callsFrom: "08:30", callsPerDay: 1 });
  assert.deepEqual(changed, { ...group, callsFrom: "08:30", callsPerDay: 1 });
  await assert.rejects(changeGroup(db, group.id, { callsFrom: "23:00" }));
});

test("번호를 어떻게 적어도 같은 사람을 찾아요", async () => {
  const { group } = await createGroup(db, "번호 모임");
  const minho = await addPerson(db, group.id, {
    name: "김민호",
    goesBy: "Minho",
    phone: "010-1234-5678",
  });
  assert.equal(minho.phone, "+821012345678");
  const ways = [
    "01012345678",
    "+82 10-1234-5678",
    "821012345678",
    "+82 010-1234-5678",
    "+82 (0)10-1234-5678",
    "0082-10-1234-5678",
  ];
  for (const written of ways) {
    assert.equal((await personWithPhone(db, group.id, written))?.id, minho.id, written);
  }
  for (const phone of ["1234", "", "001-1-202-555-0123"]) {
    const fake = { name: "가짜", goesBy: "Nobody", phone };
    await assert.rejects(addPerson(db, group.id, fake), /전화번호/);
    await assert.rejects(changePerson(db, minho, { phone }), /전화번호/);
  }
});

test("다른 그룹의 사람은 번호가 같아도 섞이지 않아요", async () => {
  const one = await createGroup(db, "하나");
  const other = await createGroup(db, "둘");
  const here = await addPerson(db, one.group.id, {
    name: "지수",
    goesBy: "Jisoo",
    phone: "010-1111-5678",
  });
  const there = await addPerson(db, other.group.id, {
    name: "지수",
    goesBy: "Jisoo",
    phone: "010-1111-5678",
  });
  assert.equal((await personWithPhone(db, one.group.id, "01011115678"))?.id, here.id);
  assert.equal((await personWithPhone(db, other.group.id, "01011115678"))?.id, there.id);
});

test("두 사람의 관계는 순서와 상관없이 하나예요", async () => {
  const { group } = await createGroup(db, "관계 모임");
  const a = await addPerson(db, group.id, {
    name: "민호",
    goesBy: "Minho",
    phone: "010-1222-5678",
  });
  const b = await addPerson(db, group.id, {
    name: "서연",
    goesBy: "Seoyeon",
    phone: "010-1333-5678",
  });
  await relate(db, { one: a.id, other: b.id, description: "대학 동기" });
  await relate(db, { one: b.id, other: a.id, description: "대학 동기, 지금은 룸메이트" });
  const [relationship, ...rest] = await relationshipsIn(db, group.id);
  assert.equal(relationship?.description, "대학 동기, 지금은 룸메이트");
  assert.equal(rest.length, 0);

  await relate(db, { one: a.id, other: b.id, description: "" });
  assert.deepEqual(await relationshipsIn(db, group.id), []);
});

test("사람을 고치고 지울 수 있어요", async () => {
  const { group } = await createGroup(db, "사람 모임");
  const person = await addPerson(db, group.id, {
    name: "하준",
    goesBy: "Hajun",
    phone: "010-1444-5678",
  });
  const changed = await changePerson(db, person, { goesBy: "Jun", birthday: "1995-03-04" });
  assert.deepEqual(changed, { ...person, goesBy: "Jun", birthday: "1995-03-04" });
  await removePerson(db, person.id);
  assert.deepEqual(await peopleIn(db, group.id), []);
});

test("서로 다른 칸을 나란히 고쳐도 둘 다 남아요", async () => {
  const { group } = await createGroup(db, "바쁜 모임");
  const person = await addPerson(db, group.id, {
    name: "도윤",
    goesBy: "Doyun",
    phone: "010-1555-5678",
  });
  const maisie = await addFriend(db, group.id, { ...friend, name: "Maisie", gender: "woman" });
  await Promise.all([
    changePerson(db, person, { about: "Likes tea." }),
    changePerson(db, person, { noCalls: { from: "2026-01-05", until: null } }),
    changePerson(db, person, { hostNotes: "저녁이 좋아요." }),
  ]);
  const [both] = await peopleIn(db, group.id);
  assert.deepEqual(
    [both?.about, both?.noCalls?.from, both?.hostNotes],
    ["Likes tea.", "2026-01-05", "저녁이 좋아요."],
  );
  await Promise.all([
    changeFriend(db, maisie, { card: "You are Maisie." }),
    changeFriend(db, maisie, { phone: "010-0000-0009" }),
  ]);
  const { card, phone } = await changeFriend(db, maisie, {});
  assert.deepEqual([card, phone], ["You are Maisie.", "+821000000009"]);
});

test("친구는 그룹마다 여자 한 명과 남자 한 명이에요", async () => {
  const { group } = await createGroup(db, "친구 모임");
  await addFriend(db, group.id, { ...friend, name: "Maisie", gender: "woman" });
  await addFriend(db, group.id, { ...friend, name: "Victor", gender: "man" });
  await assert.rejects(addFriend(db, group.id, { ...friend, name: "Nora", gender: "woman" }));
});
