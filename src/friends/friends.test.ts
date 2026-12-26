import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Database } from "../database/database.ts";
import { pretendDatabase } from "../database/pretend.ts";
import type { Friend } from "../group/friends.ts";
import { createGroup } from "../group/groups.ts";
import { daysAfter, localDate } from "../group/local-time.ts";
import { addPerson, type Person } from "../group/people.ts";
import { latest, markTold, newsOf, storiesFor, writeNews } from "./news.ts";
import { addStarterFriends } from "./starters.ts";

const TODAY = "2026-01-05";
let db: Database;
let maisie: Friend;
let victor: Friend;
let person: Person;

before(async () => {
  db = await pretendDatabase();
  const { group } = await createGroup(db, "친구들");
  const friends = await addStarterFriends(db, group.id, TODAY);
  assert.ok(friends[0] && friends[1]);
  [maisie, victor] = [friends[0], friends[1]];
  person = await addPerson(db, group.id, {
    name: "민준",
    goesBy: "Minjun",
    phone: "010-1234-5678",
  });
});
after(() => db.close());

test("서울의 날짜는 세계 표준시보다 먼저 바뀐다", () => {
  assert.equal(localDate(new Date("2026-01-05T16:00:00Z"), "Asia/Seoul"), "2026-01-06");
  assert.equal(daysAfter("2026-02-27", 3), "2026-03-02");
});

test("두 친구는 카드와 8주치 이야기를 가지고 시작한다", async () => {
  for (const friend of [maisie, victor]) {
    assert.match(friend.card, new RegExp(`^You are ${friend.name}`));
    const news = await newsOf(db, friend.id);
    assert.ok(news.length >= 30);
    assert.equal(news[0]?.since, TODAY);
    assert.ok((news.at(-1)?.since ?? "") >= daysAfter(TODAY, 56));
    for (const { what } of news) assert.doesNotMatch(what, /^#|\n#/);
  }
});

test("두 친구가 함께 겪은 일은 같은 날로 적혀 있다", async () => {
  const shared = async (friend: Friend, topic: string) =>
    (await newsOf(db, friend.id)).find((news) => news.topic === topic)?.since;
  assert.equal(await shared(maisie, "parking the van"), await shared(victor, "parking the van"));
  const speech = (await newsOf(db, maisie.id)).find(({ what }) =>
    what.includes("out loud to Victor"),
  );
  assert.equal(speech?.since, await shared(victor, "Maisie's speech"));
});

test("오지 않은 날의 소식은 보이지 않고, 이어지는 이야기는 순서대로 묶인다", async () => {
  const stories = await storiesFor(db, maisie.id, person.id, daysAfter(TODAY, 8));
  assert.equal(stories[0]?.topic, "driving test");
  assert.equal(stories[0]?.parts.length, 2);
  assert.ok(!stories.some(({ topic }) => topic === "Nils's wedding"));
});

test("한 사람에게 말한 소식이 다른 사람에게는 아직 새 소식이다", async () => {
  const other = await addPerson(db, person.groupId, {
    name: "서연",
    goesBy: "Seoyeon",
    phone: "010-1234-5679",
  });
  const isTold = async (who: Person) => {
    const [story] = await storiesFor(db, maisie.id, who.id, TODAY);
    assert.ok(story);
    return latest(story)?.isTold;
  };
  const [news] = await newsOf(db, maisie.id);
  assert.ok(news);
  await markTold(db, [news.id], person.id, null);
  await markTold(db, [news.id], person.id, null);
  assert.equal(await isTold(person), true);
  assert.equal(await isTold(other), false);
});

test("같은 날 같은 이야기를 다시 쓰면 고쳐진다", async () => {
  const news = { topic: "the roof", since: "2026-03-20", what: "The rabbit had babies." };
  await writeNews(db, maisie.id, news);
  const fixed = await writeNews(db, maisie.id, { ...news, what: "The rabbit is a grandmother." });
  assert.equal(fixed.what, "The rabbit is a grandmother.");
  const all = (await newsOf(db, maisie.id)).filter(({ since }) => since === news.since);
  assert.equal(all.length, 1);
});

test("이미 말한 소식도 글이 바뀌면 다시 새 소식이 된다", async () => {
  const news = { topic: "the attic", since: TODAY, what: "I found an old radio." };
  const { id } = await writeNews(db, victor.id, news);
  const isTold = async () => {
    const stories = await storiesFor(db, victor.id, person.id, TODAY);
    return stories.find(({ topic }) => topic === news.topic)?.parts[0]?.isTold;
  };
  await markTold(db, [id], person.id, null);
  await writeNews(db, victor.id, news);
  assert.equal(await isTold(), true, "그대로 다시 적은 글은 새 소식이 아니에요");
  await writeNews(db, victor.id, { ...news, what: "The old radio works!" });
  assert.equal(await isTold(), false);
});
