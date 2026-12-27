import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { Database } from "../database/database.ts";
import { pretendDatabase } from "../database/pretend.ts";
import { createGroup } from "../group/groups.ts";
import { localDate } from "../group/local-time.ts";
import { addPerson, type Person } from "../group/people.ts";
import {
  addExpression,
  catalogue,
  expressionsFor,
  findIn,
  retireExpression,
  syncCatalogue,
} from "./expressions.ts";
import { pick } from "./pick.ts";
import { type Progress, progressOf, record } from "./progress.ts";
import { toAsk } from "./quiz.ts";
import { chanceToRecall, type What } from "./schedule.ts";

const START = new Date("2026-01-05T10:00:00Z");
const daysAfter = (at: Date, days: number) => new Date(at.getTime() + days * 86_400_000);
let db: Database;
let person: Person;
let friendOfPerson: Person;

before(async () => {
  db = await pretendDatabase();
  await syncCatalogue(db);
  const { group } = await createGroup(db, "친구들");
  person = await addPerson(db, group.id, {
    name: "민준",
    goesBy: "Minjun",
    phone: "010-1234-5678",
  });
  friendOfPerson = await addPerson(db, group.id, {
    name: "서연",
    goesBy: "Seoyeon",
    phone: "010-1234-5679",
  });
});
after(() => db.close());

test("기본 목록의 예문마다 그 표현이 들어 있다", async () => {
  const all = await catalogue();
  assert.ok(all.length > 200);
  for (const { say, pattern = null, example = "" } of all) {
    assert.ok(findIn({ say, pattern }, example), `${say}: ${example}`);
  }
});

test("비슷하게 들려도 다른 뜻으로 한 말은 그 표현을 쓴 것으로 치지 않는다", async () => {
  const all = await catalogue();
  // 앞은 그 표현을 쓴 말이고, 뒤는 배우는 사람이 흔히 하는 다른 말이에요.
  const said: [say: string, used: string, not: string[]][] = [
    ["I should've …", "I should have told you earlier.", ["I should have breakfast."]],
    ["I used to … but not anymore", "We used to live there.", ["I'm so used to it."]],
    ["How did it go?", "How did your interview go?", ["How did you go there?"]],
    ["It's packed", "The subway was so packed.", ["I packed my bag last night."]],
    ["It comes with …", "Does it come with fries?", ["Do you want to come with me?"]],
    ["It's on the quiet side", "He's on the shy side.", ["It's on the left side."]],
    ["It's not that …, it's just …", "It's not that I hate it.", ["It's not that expensive."]],
    ["How do I put this …", "How do I put this?", ["He is, how can I say, very quiet."]],
    ["get stuck in traffic", "I was stuck in traffic.", ["There was a traffic jam."]],
    [
      "at first …, but then …",
      "At first I hated it, but I got into it.",
      ["At first, I boil water."],
    ],
    ["just in case", "Take a coat, just in case.", ["In case of my company, we work late."]],
    [
      "I feel like …",
      "I feel like nobody cares.",
      ["I feel like pizza.", "I feel like going out."],
    ],
    ["What time works for you?", "Does Friday work for you?", ["He works for me."]],
    ["It's kind of like …", "It's kind of like a pancake.", ["I kind of like it."]],
    [
      "have people over",
      "I had some friends over.",
      ["I have to start over.", "I had to go over there."],
    ],
    [
      "I can't make it",
      "Sorry, I can't make it tonight.",
      ["I make it with pork.", "I'll make it at home.", "I don't know how to make it."],
    ],
    [
      "It's up to you",
      "I'll leave it up to you.",
      ["A stranger came up to me.", "I'll make it up to you."],
    ],
    [
      "I'm up for …",
      "Are you up for a movie?",
      ["I woke up for the meeting.", "We met up for a drink."],
    ],
    [
      "That makes sense",
      "Oh, that makes total sense.",
      ["You're not making sense.", "It doesn't make any sense.", "That makes no sense."],
    ],
  ];
  for (const [say, used, others] of said) {
    const expression = all.find((one) => one.say === say);
    assert.ok(expression, say);
    const isFound = (text: string) => Boolean(findIn({ pattern: null, ...expression }, text));
    assert.ok(isFound(used), used);
    for (const text of others) assert.ok(!isFound(text), `${say}: ${text}`);
  }
});

test("기본 목록은 다시 맞춰도 늘어나지 않고, 목록에서 빠진 표현은 더 섞지 않는다", async () => {
  const count = (await catalogue()).length;
  await db.query(
    `insert into expressions (say, meaning, kind, level) values ('old saying', '옛말', 'x', 1)`,
  );
  await syncCatalogue(db);
  const now = await expressionsFor(db, person);
  assert.equal(now.length, count);
  assert.ok(!now.some(({ say }) => say === "old saying"));
});

test("정규식이 없는 표현도 빈자리에 다른 말을 넣어 쓴 것을 찾는다", () => {
  const said = { say: "I ran out of …", pattern: null };
  assert.equal(findIn(said, "Yeah, I ran out of milk."), "I ran out of");
  assert.equal(
    findIn({ say: "drop … off", pattern: null }, "I'll drop my bag off."),
    "drop my bag off",
  );
  assert.equal(findIn(said, "I ran home."), undefined);
  assert.equal(findIn(said, "I ran straight out of there."), undefined);
  const found = (say: string, text: string) => findIn({ say, pattern: null }, text);
  assert.equal(
    found("look forward to …ing", "I look forward to seeing you."),
    "look forward to seeing",
  );
  assert.equal(
    found("look forward to ~ing", "I look forward to seeing you."),
    "look forward to seeing",
  );
  assert.equal(found("look forward to …ing", "I look forward to the trip."), undefined);
  assert.equal(found("talk ... into it", "I'll talk my sister into it."), "talk my sister into it");
});

test("정규식이 없는 표현은 때나 사람에 따라 모양이 바뀌어도 찾는다", () => {
  const found = (say: string, text: string) => findIn({ say, pattern: null }, text);
  const same = [
    ["talk … into it", "My sister talked me into it.", "talked me into it"],
    ["slipped my mind", "It slips her mind all the time.", "slips her mind"],
    ["tie the knot", "They tied the knot in May.", "tied the knot"],
    ["proud of myself", "You should be proud of yourself!", "proud of yourself"],
    ["running late", "I always run late.", "run late"],
    ["set me up", "She's setting them up.", "setting them up"],
    ["hit the spot", "That really hits the spot.", "hits the spot"],
    ["play it by ear", "We just played it by ear.", "played it by ear"],
    ["try harder", "I tried harder.", "tried harder"],
    ["the leftovers", "I ate the leftovers.", "the leftovers"],
  ] as const;
  for (const [say, text, part] of same) assert.equal(found(say, text), part);
  const others = [
    ["proud of myself", "I'm proud of my son."],
    ["call it a day", "I called her a cab."],
    ["back out", "I went back outside."],
  ] as const;
  for (const [say, text] of others) assert.equal(found(say, text), undefined);
});

test("낱말 중간에서 끊어 읽지 않고, 한국어가 바로 붙어도 찾는다", async () => {
  const found = (say: string, text: string) => findIn({ say, pattern: null }, text);
  assert.equal(found("I made it to …", "I made it tonight."), undefined);
  assert.equal(found("burned out", "나 완전 burned out이야."), "burned out");
  const usedTo = (await catalogue()).find(({ say }) => say.startsWith("I used to"));
  assert.ok(usedTo);
  const isFound = (text: string) => Boolean(findIn({ pattern: null, ...usedTo }, text));
  assert.ok(isFound("I used to run."));
  for (const text of ["I'm used to it.", "You're used to it.", "He wasn't used to it."]) {
    assert.ok(!isFound(text), text);
  }
});

test("막혔던 말은 그 사람에게만 섞는다", async () => {
  const own = await addExpression(db, person.groupId, {
    personId: person.id,
    say: "my skin breaks out",
    meaning: "피부가 뒤집어지다",
  });
  const has = async (who: Person) =>
    (await expressionsFor(db, who)).some(({ id }) => id === own.id);
  assert.equal(await has(person), true);
  assert.equal(await has(friendOfPerson), false);
  await retireExpression(db, own.id);
  assert.equal(await has(person), false);
});

test("듣기만 한 동안은 일정이 없고, 스스로 쓰면 다시 만날 때가 점점 멀어진다", async () => {
  const [expression] = await expressionsFor(db, person);
  assert.ok(expression);
  const meet = async (what: What, at: Date) => {
    await record(db, { personId: person.id, expressionId: expression.id, what }, at);
    const all = await progressOf(db, person);
    return all.find((one) => one.expression.id === expression.id);
  };
  const heard = await meet("heard", START);
  assert.deepEqual([heard?.stage, heard?.schedule], ["heard", null]);
  const helped = await meet("helped", daysAfter(START, 2));
  assert.deepEqual([helped?.stage, helped?.schedule], ["helped", null]);

  let at = daysAfter(START, 4);
  let gap = 0;
  for (const stage of ["used", "used", "settled"]) {
    const now = await meet("used", at);
    assert.equal(now?.stage, stage);
    assert.ok(now?.schedule);
    assert.ok(now.schedule.due.getTime() - at.getTime() > gap);
    assert.ok(chanceToRecall(now.schedule, now.schedule.due) < 0.92);
    gap = now.schedule.due.getTime() - at.getTime();
    at = now.schedule.due;
  }
  const forgot = await meet("forgot", at);
  assert.ok(forgot?.schedule);
  assert.ok(forgot.schedule.due.getTime() - at.getTime() < gap);
  // 늦게 되짚은 통화는, 그 뒤에 글로 연습한 것보다 먼저 있던 일이에요.
  const late = await meet("used", START);
  assert.deepEqual(late?.schedule, forgot.schedule);
});

test("다시 물을 날이 되면 그날 아침부터 묻는다", async () => {
  const [, expression] = await expressionsFor(db, person);
  assert.ok(expression);
  const evidence = { personId: person.id, expressionId: expression.id, what: "used" } as const;
  await record(db, evidence, new Date("2026-01-05T21:00:00+09:00"));
  const isIt = (one: Progress) => one.expression.id === expression.id;
  const progress = (await progressOf(db, person)).filter(isIt);
  const due = progress[0]?.schedule?.due;
  assert.ok(due);
  const morning = new Date(`${localDate(due, "Asia/Seoul")}T08:00:00+09:00`);
  assert.deepEqual(toAsk(progress, "Asia/Seoul", daysAfter(morning, -1)), []);
  assert.deepEqual(toAsk(progress, "Asia/Seoul", morning), progress);
});

test("원래 알던 말이라고 하면, 방금 써 본 말이어도 한 주 넘게 묻지 않는다", async () => {
  const [, , expression] = await expressionsFor(db, person);
  assert.ok(expression);
  const evidence = { personId: person.id, expressionId: expression.id } as const;
  const isIt = (one: Progress) => one.expression.id === expression.id;
  const dueAfter = async (what: "used" | "knew", at: Date) => {
    await record(db, { ...evidence, what }, at);
    return (await progressOf(db, person)).find(isIt)?.schedule?.due as Date;
  };
  await dueAfter("used", START);
  const soon = await dueAfter("knew", new Date(START.getTime() + 3_600_000));
  assert.ok(soon > daysAfter(START, 7), `${soon}`);
  // 이미 한참 뒤로 미뤄 둔 표현을 다시 안다고 하면 더 뒤로 가요.
  const later = await dueAfter("knew", daysAfter(START, 30));
  assert.ok(later > daysAfter(START, 60), `${later}`);
});

test("며칠에 걸쳐 썼는지는 그룹이 사는 곳의 날짜로 센다", async () => {
  const [, , , expression] = await expressionsFor(db, person);
  assert.ok(expression);
  const use = async (at: string) => {
    const evidence = { personId: person.id, expressionId: expression.id, what: "used" } as const;
    await record(db, evidence, new Date(`${at}:00+09:00`));
    const isIt = (one: Progress) => one.expression.id === expression.id;
    return (await progressOf(db, person)).find(isIt)?.stage;
  };
  // 세계 표준시로는 벌써 사흘이에요.
  for (const at of ["2026-01-06T01:00", "2026-01-06T10:00", "2026-01-07T10:00"]) {
    assert.equal(await use(at), "used");
  }
  assert.equal(await use("2026-01-08T01:00"), "settled");
});

test("아직 못 쓰는 표현은 몇 개만 돌려 가며 되풀이하고, 자리가 있을 때만 새 표현을 들인다", async () => {
  const [group] = await db.query<{ id: string }>("select id from groups limit 1");
  assert.ok(group);
  const newcomer = await addPerson(db, group.id, {
    name: "하준",
    goesBy: "Hajun",
    phone: "010-1234-5670",
  });
  const met = new Set<string>();
  for (let day = 0; day < 14; day += 1) {
    const now = daysAfter(START, day);
    const picked = pick(await progressOf(db, newcomer), { level: 2, now, random: () => 0.5 });
    assert.ok(picked.length <= 8);
    for (const { id } of picked) {
      met.add(id);
      await record(db, { personId: newcomer.id, expressionId: id, what: "heard" }, now);
    }
  }
  assert.equal(met.size, 9);
});

test("막혔던 말이 많이 쌓여도 요즘 것 몇 개만 되풀이하고, 새 표현이 들어올 자리를 남긴다", async () => {
  const [group] = await db.query<{ id: string }>("select id from groups limit 1");
  assert.ok(group);
  const newcomer = await addPerson(db, group.id, {
    name: "지우",
    goesBy: "Jiwoo",
    phone: "010-1234-5671",
  });
  for (let day = 0; day < 12; day += 1) {
    const own = { personId: newcomer.id, say: `stuck ${day}`, meaning: "막힌 말" };
    const { id } = await addExpression(db, group.id, own);
    const evidence = { personId: newcomer.id, expressionId: id, what: "stuck" } as const;
    await record(db, evidence, daysAfter(START, day));
  }
  const now = daysAfter(START, 14);
  const picked = pick(await progressOf(db, newcomer), { level: 2, now, random: () => 0.5 });
  assert.equal(picked.length, 8);
  assert.deepEqual(picked.flatMap(({ say, personId }) => (personId ? [say] : [])).toSorted(), [
    "stuck 10",
    "stuck 11",
    "stuck 8",
    "stuck 9",
  ]);
});

test("스스로 써 본 표현은 잊을 때쯤 먼저 꺼내되, 새 표현이 들어올 자리를 남긴다", async () => {
  const expressions = (await expressionsFor(db, friendOfPerson)).slice(0, 4);
  for (const { id } of expressions) {
    const evidence = { personId: friendOfPerson.id, expressionId: id } as const;
    await record(db, { ...evidence, what: "used" }, START);
  }
  const progress = await progressOf(db, friendOfPerson);
  const isUsed = (one: { id: string }) => expressions.some(({ id }) => id === one.id);
  const choose = (day: number) =>
    pick(progress, { level: 2, now: daysAfter(START, day), random: () => 0.5 });
  assert.equal(choose(1).filter(isUsed).length, 0, "어제 쓴 표현은 아직 때가 아니에요");
  assert.deepEqual(choose(10).map(isUsed).slice(0, 4), [true, true, true, false]);
});

test("그룹 모두에게 넣은 표현도 본인이 막혔던 말처럼 수준과 상관없이 먼저 들인다", async () => {
  const { group } = await createGroup(db, "표현 모임");
  const newcomer = await addPerson(db, group.id, {
    name: "도윤",
    goesBy: "Doyun",
    phone: "010-1234-5672",
  });
  const says = ["one for all", "another for all"];
  for (const say of says) await addExpression(db, group.id, { say, meaning: "뜻", level: 4 });
  const progress = await progressOf(db, newcomer);
  for (let seed = 0; seed < 40; seed += 1) {
    const picked = pick(progress, { level: 1, random: () => seed / 40 });
    assert.deepEqual(
      says.filter((say) => picked.some((one) => one.say === say)),
      says,
    );
  }
});

test("넣어 달라고 한 표현은 자리가 차 있어도 다음 통화부터 네 개씩 되풀이하고, 스스로 쓰게 되면 다음 것을 들인다", async () => {
  const { group } = await createGroup(db, "여행 모임");
  const traveler = await addPerson(db, group.id, {
    name: "예나",
    goesBy: "Yena",
    phone: "010-1234-5673",
  });
  const meet = (expressionId: string, what: What, day: number) =>
    record(db, { personId: traveler.id, expressionId, what }, daysAfter(START, day));
  for (const { id } of (await expressionsFor(db, traveler)).slice(0, 9)) await meet(id, "heard", 0);
  for (let i = 0; i < 6; i += 1) {
    await addExpression(db, group.id, { personId: traveler.id, say: `trip ${i}`, meaning: "뜻" });
  }
  let turn = 0;
  const random = () => {
    turn = (turn + 0.37) % 1;
    return turn;
  };
  const met = new Map<string, number>();
  const call = async (day: number) => {
    const picked = pick(await progressOf(db, traveler), {
      level: 2,
      now: daysAfter(START, day),
      random,
    });
    for (const { id, say } of picked) {
      await meet(id, "heard", day);
      if (say.startsWith("trip")) met.set(id, (met.get(id) ?? 0) + 1);
    }
    // 통화마다 새로 막히는 말이 생겨도 밀려나지 않아야 해요.
    for (let i = 0; i < 3; i += 1) {
      const own = { personId: traveler.id, say: `stuck ${day} ${i}`, meaning: "막힌 말" };
      await meet((await addExpression(db, group.id, own)).id, "stuck", day);
    }
  };
  await call(2);
  assert.equal(met.size, 4);
  for (const day of [4, 6, 8, 10, 12, 14]) await call(day);
  assert.equal(met.size, 4);
  assert.ok(
    [...met.values()].every((times) => times >= 2),
    `${[...met.values()]}`,
  );
  const [first] = met.keys();
  assert.ok(first);
  await meet(first, "used", 15);
  await call(16);
  assert.equal(met.size, 5);
});

test("새 표현은 지금 수준에 맞는 것만 고른다", async () => {
  const progress = (await progressOf(db, friendOfPerson)).filter(({ stage }) => stage === "new");
  for (let seed = 0; seed < 40; seed += 1) {
    const [easy] = pick(progress, { level: 1, random: () => seed / 40 });
    const [hard] = pick(progress, { level: 4, random: () => seed / 40 });
    assert.ok((easy?.level ?? 9) <= 2);
    assert.ok((hard?.level ?? 0) >= 3);
  }
});
