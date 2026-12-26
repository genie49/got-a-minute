import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { addCall, type Call, callWithId, changeCall } from "../calls/calls.ts";
import type { Said } from "../conversation/turn.ts";
import type { Database } from "../database/database.ts";
import { pretendDatabase } from "../database/pretend.ts";
import { latest, newsOf, storiesFor } from "../friends/news.ts";
import { addStarterFriends } from "../friends/starters.ts";
import type { Friend } from "../group/friends.ts";
import { createGroup } from "../group/groups.ts";
import { addPerson, type Person, relate } from "../group/people.ts";
import { syncCatalogue } from "../learning/expressions.ts";
import { addClue, levelHistory } from "../learning/level-clues.ts";
import { progressOf } from "../learning/progress.ts";
import { canHear, memoriesOf, remember } from "../memory/memories.ts";
import { PretendClerk } from "./pretend.ts";
import { reviewCall, talkIn } from "./review.ts";

const PICKED_UP_AT = new Date("2026-01-06T10:00:00Z");
const NO_NOTES = { secrets: [], notes: [], mine: [], outdated: [], told: [] };
const NO_TIP_OFFS = { tips_off: [] };
const NO_LANGUAGE = { summary: "", stuck: [], missed: [], better: [], misused: [] };
const note = (what: string, quote = "I told you.") => {
  return { quote, what, day: null, lasting: false, private: false, skip: false };
};
const phrase = (quote: string, say: string, { hard = "everyday", again = true } = {}) => {
  return { quote, say, meaning: "뜻", example: `${say}.`, hard, again, is_name: false };
};
const lines = (...texts: string[]): Said[] =>
  texts.map((text) => {
    const [, who, words = ""] = text.match(/^(F|U|N): (.+)$/) ?? [];
    return { who: who === "F" ? "friend" : who === "U" ? "user" : "note", text: words };
  });

let db: Database;
let emma: Friend;
let victor: Friend;
let minjun: Person;
let seoyeon: Person;
let call: Call;

before(async () => {
  db = await pretendDatabase();
  await syncCatalogue(db);
  const { group } = await createGroup(db, "친구들");
  const [one, other] = await addStarterFriends(db, group.id, "2026-01-05");
  assert.ok(one && other);
  [emma, victor] = [one, other];
  minjun = await addPerson(db, group.id, {
    name: "민준",
    goesBy: "Minjun",
    phone: "010-1234-5678",
  });
  seoyeon = await addPerson(db, group.id, {
    name: "서연",
    goesBy: "Seoyeon",
    phone: "010-1234-5679",
  });
  await relate(db, { one: minjun.id, other: seoyeon.id, description: "cousins" });
});
after(() => db.close());
beforeEach(async () => {
  await db.query("delete from calls");
  await db.query("delete from memories");
  await db.query("delete from evidence");
  await db.query("delete from level_clues");
  call = await addCall(db, {
    friendId: emma.id,
    personId: minjun.id,
    direction: "to person",
    status: "finished",
  });
});

const finishWith = (transcript: Said[]) =>
  changeCall(db, call.id, { transcript, pickedUpAt: PICKED_UP_AT, endedAt: PICKED_UP_AT });
const stageOf = async (say: string) =>
  (await progressOf(db, minjun)).find((one) => one.expression.say === say)?.stage;

test("누구에 대한 일인지 나눠 기억하고, 바뀐 일은 바로잡고, 말한 소식을 적어 둔다", async () => {
  const old = await remember(db, emma.id, {
    about: minjun.id,
    what: "Minjun lives in Mapo.",
    learnedOn: "2026-01-01",
  });
  await finishWith(
    lines("F: Hey! What's up?", "U: I moved to Suwon, and Seoyeon started running every morning."),
  );
  const news = await newsOf(db, emma.id);
  const [first] = await storiesFor(db, emma.id, minjun.id, "2026-01-06");
  assert.ok(first);
  const clerk = new PretendClerk(
    {
      secrets: ["Seoyeon runs"],
      notes: [
        {
          ...note("Minjun moved from Mapo to Suwon."),
          about: "Minjun",
          day: "2026-01-03",
          lasting: true,
        },
        {
          ...note("Minjun told you that Seoyeon runs."),
          about: "Seoyeon",
          day: "언젠가",
          private: true,
        },
        { ...note("Minjun is Seoyeon's cousin."), about: "Minjun", skip: true },
        { ...note("Minjun "), about: "Minjun" },
      ],
      mine: [{ ...note("Emma can't whistle."), lasting: true }],
      outdated: [1, 99],
      told: [1],
    },
    NO_TIP_OFFS,
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);

  const kept = await memoriesOf(db, emma.id);
  assert.deepEqual(
    kept.map(({ about, happensOn, isLasting, isPrivate, toldBy }) => ({
      about,
      happensOn,
      isLasting,
      isPrivate,
      toldBy,
    })),
    [
      {
        about: minjun.id,
        happensOn: "2026-01-03",
        isLasting: true,
        isPrivate: false,
        toldBy: minjun.id,
      },
      {
        about: seoyeon.id,
        happensOn: null,
        isLasting: false,
        isPrivate: true,
        toldBy: minjun.id,
      },
      { about: null, happensOn: null, isLasting: true, isPrivate: false, toldBy: minjun.id },
    ],
  );
  assert.ok(!kept.some(({ id }) => id === old.id));
  const told = (await storiesFor(db, emma.id, minjun.id, "2026-01-06")).flatMap(({ parts }) =>
    parts.filter(({ isTold }) => isTold),
  );
  assert.deepEqual(
    told.map(({ id }) => id),
    [latest(first)?.id],
  );
  assert.ok(news.length > told.length);

  const [form] = clerk.forms;
  assert.match(form?.text ?? "", /Tuesday, 2026-01-06/);
  assert.match(form?.text ?? "", /Minjun and Seoyeon: cousins\./);
  assert.match(form?.text ?? "", /1\. \[Minjun\] Minjun lives in Mapo\./);
});

test("있을 거라던 날의 일을 새로 적으면 앞의 것은 내리고, 들었다고만 하면 지나간 일로 적는다", async () => {
  const planned = (about: Person, what: string, happensOn: string) =>
    remember(db, emma.id, { about: about.id, what, happensOn, learnedOn: "2026-01-02" });
  await planned(minjun, "Minjun has a job interview.", "2026-01-05");
  await planned(minjun, "Minjun is giving a talk.", "2026-01-03");
  await planned(minjun, "Minjun is seeing the dentist.", "2026-01-04");
  await planned(minjun, "Minjun is moving.", "2026-01-15");
  await planned(seoyeon, "Seoyeon is having a party.", "2026-01-04");
  await finishWith(lines("F: Hey!", "U: The interview was great, they called me the same day."));
  const interview = { ...note("Minjun's interview went well."), day: "2026-01-05" };
  const talk = note("Minjun's talk on January 3, 2026 went badly.");
  const clerk = new PretendClerk(
    {
      ...NO_NOTES,
      notes: [interview, talk].map((one) => ({ ...one, about: "Minjun" })),
      outdated: [5],
    },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.match(
    clerk.forms[0]?.text ?? "",
    /1\. \[Minjun\] Minjun has a job interview\. \(2026-01-05\)/,
  );
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map(({ what, isOver }) => [what, isOver]),
    [
      ["Minjun is seeing the dentist.", false],
      ["Minjun is moving.", false],
      ["Seoyeon is having a party.", true],
      ["Minjun's interview went well.", false],
      ["Minjun's talk on January 3, 2026 went badly.", false],
    ],
  );
});

test("그날 아침 통화에서 다른 일을 들었다고, 아직 오지 않은 약속을 내리지 않는다", async () => {
  const today = { happensOn: "2026-01-06", learnedOn: "2026-01-02" };
  const interview = "Minjun has a job interview with a design studio on January 6.";
  const checkup = "Minjun has a checkup at the hospital.";
  for (const what of [interview, checkup]) {
    await remember(db, emma.id, { about: minjun.id, what, ...today });
  }
  await finishWith(
    lines("F: Big day!", "U: The checkup went fine, but I lost my wallet with my ID."),
  );
  const notes = ["Minjun lost a wallet with an ID on January 6.", "Minjun's checkup went fine."];
  const clerk = new PretendClerk(
    {
      ...NO_NOTES,
      notes: notes.map((what) => ({ ...note(what), about: "Minjun", day: today.happensOn })),
    },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map(({ what }) => what),
    [interview, ...notes],
  );
});

test("그날이 지난 뒤에 들은 일이 그 약속의 일이면 앞의 것을 내리고, 다른 일이면 남긴다", async () => {
  const day = { happensOn: "2026-01-03", learnedOn: "2026-01-02" };
  const cases: [plan: string, heard: string, isKept: boolean][] = [
    [
      "Minjun has a job interview on Saturday morning, January 3.",
      "Minjun's mom visited Seoul on Saturday morning, January 3.",
      true,
    ],
    // 비밀을 엉뚱한 일로 내리면, 그 뒷이야기가 비밀인 줄 모르게 돼요.
    [
      "Minjun has a job interview and doesn't want Seoyeon to know.",
      "Minjun made dumplings with Seoyeon.",
      true,
    ],
    ["Minjun is going to get married.", "Minjun got a new phone and went for a run.", true],
    ["Minjun wants a day off because of a show.", "Minjun got wet because of the snow.", true],
    ["Minjun is moving to Suwon.", "Minjun moved, and it took all day.", false],
    ["Minjun is taking a road test.", "Minjun failed the road test.", false],
  ];
  for (const [plan, heard, isKept] of cases) {
    await db.query("delete from memories");
    call = await addCall(db, call);
    await remember(db, emma.id, { about: minjun.id, what: plan, ...day });
    await finishWith(lines("F: How was Saturday?", "U: It was a long day. I will tell you."));
    const clerk = new PretendClerk(
      { ...NO_NOTES, notes: [{ ...note(heard), about: "Minjun", day: day.happensOn }] },
      NO_LANGUAGE,
    );
    await reviewCall(db, clerk, call.id);
    assert.deepEqual(
      (await memoriesOf(db, emma.id)).map(({ what }) => what),
      isKept ? [plan, heard] : [heard],
    );
  }
});

test("비밀의 뒷이야기는 옛 비밀을 대신하더라도 비밀로 적는다", async () => {
  const secret = { about: minjun.id, toldBy: minjun.id, isPrivate: true, learnedOn: "2026-01-02" };
  const interview = { what: "Minjun has a secret interview.", happensOn: "2026-01-05" };
  await remember(db, emma.id, { ...secret, what: "Minjun might quit his job." });
  await remember(db, emma.id, { ...secret, ...interview });
  await finishWith(
    lines("F: How's work?", "U: The interview went well! My last day is January 30."),
  );
  const fresh = [
    note("Minjun's last day at work is January 30."),
    { ...note("Minjun's interview went well."), day: interview.happensOn },
  ];
  const clerk = new PretendClerk(
    { ...NO_NOTES, notes: fresh.map((one) => ({ ...one, about: "Minjun" })), outdated: [1] },
    { tips_off: [1, 2] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.equal(
    clerk.forms.find(({ text }) => text.startsWith("Secrets:"))?.text,
    `Secrets:
- Minjun might quit his job.
- Minjun has a secret interview.

Notes:
1. Minjun's last day at work is January 30.
2. Minjun's interview went well.`,
  );
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map((one) => [one.what, canHear(one, seoyeon.id)]),
    fresh.map(({ what }) => [what, false]),
  );
});

test("호스트가 두 친구에게 함께 알려 준 일은, 한 친구에게 비밀이라고 하면 둘 다 비밀로 지킨다", async () => {
  const [party, cat] = ["Minjun is planning a party for Seoyeon.", "Seoyeon has a cat."];
  const job = "Minjun might quit his job.";
  for (const { id } of [emma, victor]) {
    for (const what of [party, cat, job]) {
      const about = what === job ? minjun.id : seoyeon.id;
      await remember(db, id, { about, what, learnedOn: "2026-01-02" });
    }
  }
  await finishWith(
    lines("F: Hey!", "U: I'm quitting in March. Keep that and the party quiet, okay?"),
  );
  const quitting = { ...note("Minjun is quitting his job in March."), private: true };
  const clerk = new PretendClerk(
    {
      ...NO_NOTES,
      secrets: ["the party for Seoyeon"],
      notes: [{ ...quitting, about: "Minjun" }],
      outdated: [3],
    },
    { tips_off: [1, 3] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  const toldTo = async (friend: Friend, person: Person) =>
    (await memoriesOf(db, friend.id))
      .filter((one) => canHear(one, person.id))
      .map(({ what }) => what);
  assert.deepEqual(await toldTo(emma, minjun), [party, cat, quitting.what]);
  assert.deepEqual(await toldTo(victor, minjun), [party, cat, job]);
  for (const friend of [emma, victor]) assert.deepEqual(await toldTo(friend, seoyeon), [cat]);
});

test("비밀을 짐작하게 하는 이야기는 전에 들은 것까지 비밀로 적는다", async () => {
  const known = [
    { about: minjun.id, what: "Minjun has seen a small office for rent." },
    { about: minjun.id, what: "Minjun has a cat." },
    { about: seoyeon.id, toldBy: seoyeon.id, what: "Seoyeon plays the cello." },
  ];
  for (const one of known) await remember(db, emma.id, { ...one, learnedOn: "2026-01-02" });
  await finishWith(lines("F: Hey!", "U: I'm quitting my job, but please don't tell Seoyeon yet."));
  const fresh = [
    { ...note("Minjun is quitting his job."), private: true },
    note("Minjun is drawing a logo."),
    note("Minjun fixed his bike."),
  ];
  const clerk = new PretendClerk(
    { ...NO_NOTES, notes: fresh.map((one) => ({ ...one, about: "Minjun" })) },
    { tips_off: [1, 3, 9] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  const asked = clerk.forms.find(({ text }) => text.startsWith("Secrets:"));
  assert.equal(
    asked?.text,
    `Secrets:
- Minjun is quitting his job.

Notes:
1. Minjun has seen a small office for rent.
2. Minjun has a cat.
3. Minjun is drawing a logo.
4. Minjun fixed his bike.`,
  );
  const secrets = (await memoriesOf(db, emma.id)).filter(({ isPrivate }) => isPrivate);
  assert.deepEqual(
    secrets.map(({ what }) => what),
    [
      "Minjun has seen a small office for rent.",
      "Minjun is quitting his job.",
      "Minjun is drawing a logo.",
    ],
  );
});

test("그냥 하던 이야기를 나중에 비밀로 해 달라고 하면, 부탁한 사람만 듣게 된다", async () => {
  const known = [
    { about: minjun.id, toldBy: seoyeon.id, what: "Minjun might quit his job." },
    { about: seoyeon.id, toldBy: minjun.id, what: "Minjun is getting Seoyeon a cello bow." },
    { about: seoyeon.id, toldBy: seoyeon.id, what: "Seoyeon plays the cello." },
  ];
  for (const one of known) await remember(db, emma.id, { ...one, learnedOn: "2026-01-02" });
  await finishWith(lines("F: Hey!", "U: Please keep my job and the bow between us, okay?"));
  const again = { ...note("Minjun might quit his job."), about: "Minjun" };
  const clerk = new PretendClerk(
    { ...NO_NOTES, secrets: ["the cello bow"], notes: [{ ...again, private: true, skip: true }] },
    { tips_off: [2] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  const asked = clerk.forms.find(({ text }) => text.startsWith("Secrets:"));
  assert.equal(
    asked?.text,
    `Secrets:
- the cello bow
- Minjun might quit his job.

Notes:
1. Minjun might quit his job.
2. Minjun is getting Seoyeon a cello bow.`,
  );
  const memories = await memoriesOf(db, emma.id);
  assert.deepEqual(
    memories.map((one) => [canHear(one, minjun.id), canHear(one, seoyeon.id)]),
    [
      [true, false],
      [true, false],
      [true, true],
    ],
  );
});

test("다른 사람이 털어놓은 비밀은 이 통화에서 들은 일로 다시 적지 않게 보여 주지 않는다", async () => {
  await remember(db, emma.id, {
    about: seoyeon.id,
    what: "Seoyeon is moving to Jeju.",
    isPrivate: true,
    toldBy: seoyeon.id,
    learnedOn: "2026-01-02",
  });
  await remember(db, emma.id, {
    about: minjun.id,
    what: "Minjun is planning a surprise.",
    isPrivate: true,
    toldBy: minjun.id,
    learnedOn: "2026-01-02",
  });
  await finishWith(lines("F: Hey!", "U: Seoyeon is acting strange. Do you know what is going on?"));
  const clerk = new PretendClerk(NO_NOTES, NO_LANGUAGE);
  await reviewCall(db, clerk, call.id);
  const asked = clerk.forms.map(({ text }) => text).join("\n");
  assert.match(asked, /planning a surprise/);
  assert.doesNotMatch(asked, /Jeju/);
});

test("이미 아는 일을 그대로 다시 적으면 하나만 남긴다", async () => {
  const what = "Minjun has a cat.";
  await remember(db, emma.id, { about: minjun.id, what, learnedOn: "2026-01-02" });
  await finishWith(lines("F: How's the cat?", "U: She is good. She sleeps all day on my bed."));
  const clerk = new PretendClerk(
    { ...NO_NOTES, notes: [{ ...note(what), about: "Minjun" }] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.equal((await memoriesOf(db, emma.id)).length, 1);
});

test("친구가 자기 이야기를 상대의 일로도 적으면 하나만 남긴다", async () => {
  await finishWith(
    lines("F: I failed my road test again.", "U: Oh no, what did you do wrong this time?"),
  );
  const failed = note("Emma failed her road test.");
  const clerk = new PretendClerk(
    { ...NO_NOTES, notes: [{ ...failed, about: "Minjun" }], mine: [failed] },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map(({ about }) => about),
    [null],
  );
});

test("친구와 이름이 비슷한 사람의 일을 친구의 일로 적지 않는다", async () => {
  const victoria = await addPerson(db, victor.groupId, {
    name: "빅토리아",
    goesBy: "Victoria",
    phone: "010-1234-5670",
  });
  call = await addCall(db, { ...call, friendId: victor.id, personId: victoria.id });
  await finishWith(lines("F: What's new?", "U: I have a cat now. You burned your hand again?"));
  const notes = [note("Victoria has a cat."), note("Victor's hand is burned.")];
  const clerk = new PretendClerk(
    { ...NO_NOTES, notes: notes.map((one) => ({ ...one, about: "Victoria" })) },
    NO_LANGUAGE,
  );
  await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    (await memoriesOf(db, victor.id)).map(({ about }) => about),
    [victoria.id, null],
  );
});

test("친구가 넘겨짚은 일은 상대가 맞장구만 쳤으면 기억하지 않고, 맞다고 했으면 기억한다", async () => {
  await finishWith(
    lines(
      "F: Victor said you two go way back.",
      "U: 음. 오케이.",
      "F: I heard you moved to Busan.",
      "U: 아, 네...",
      "F: You have a cat too, right?",
      "U: 네.",
      "F: Your sister's getting married, I heard.",
      "U: Yes, that's right. I worked late today, very busy.",
    ),
  );
  const notes = [
    note("Minjun knows Victor from way back.", "음. 오케이."),
    note("Minjun goes way back with Victor.", "you two go way back"),
    note("Minjun moved to Busan.", "I heard you moved to Busan. / 아, 네..."),
    note("Minjun is somebody's old friend.", ""),
    note("Minjun has a cat.", "네."),
    note("Minjun's sister is getting married.", "Your sister's getting married, I heard."),
  ].map((one) => ({ ...one, about: "Minjun" }));
  await reviewCall(db, new PretendClerk({ ...NO_NOTES, notes }, NO_LANGUAGE), call.id);
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map(({ what }) => what),
    ["Minjun has a cat.", "Minjun's sister is getting married."],
  );
});

test("달력에 없는 날짜는 비워 두고 나머지는 그대로 기억한다", async () => {
  await finishWith(lines("F: When is it?", "U: My wedding is on February thirtieth, I think."));
  const wedding = { ...note("Minjun is getting married."), about: "Minjun", day: "2026-02-30" };
  const clerk = new PretendClerk({ ...NO_NOTES, notes: [wedding] }, NO_LANGUAGE);
  await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    (await memoriesOf(db, emma.id)).map(({ what, happensOn }) => [what, happensOn]),
    [["Minjun is getting married.", null]],
  );
});

test("표현을 들었는지, 따라 썼는지, 스스로 썼는지 글에서 직접 찾는다", async () => {
  await finishWith(
    lines(
      "F: I ended up staying home. I couldn't help laughing.",
      "U: Me too, I ended up sleeping all day.",
      "F: Nice. What do you usually do?",
      "U: It depends on the weather.",
    ),
  );
  await reviewCall(db, new PretendClerk(NO_NOTES, NO_LANGUAGE), call.id);
  assert.equal(await stageOf("I couldn't help …ing"), "heard");
  assert.equal(await stageOf("I always end up …ing"), "helped");
  assert.equal(await stageOf("It depends on …"), "used");
});

test("무슨 뜻이냐고 되물으면서 따라 한 말은 쓴 것으로 치지 않는다", async () => {
  await finishWith(
    lines(
      "F: I couldn't help laughing. I ended up crying.",
      "U: Sorry, what does couldn't help mean? And what is ended up?",
      "F: It just happened, I couldn't stop it.",
      "U: Ah okay. Me too, I ended up sleeping all day yesterday.",
    ),
  );
  const missed = [
    phrase("I couldn't help laughing", "couldn't help laughing"),
    phrase("I ended up crying", "ended up"),
  ];
  const clerk = new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, missed });
  const { used } = await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    used.map(({ say, quote }) => [say, quote]),
    [["I always end up …ing", "Ah okay. Me too, I ended up sleeping all day yesterday."]],
  );
  assert.equal(await stageOf("I couldn't help …ing"), "heard");
  assert.equal(await stageOf("I always end up …ing"), "helped");
});

test("막힌 말과 되물은 말은 그 사람의 표현이 되고, 하지 않은 말이나 되묻지 않은 말은 버린다", async () => {
  await finishWith(
    lines(
      "F: You okay?",
      "U: Yesterday I ate too much, and 체했어, so I couldn't sleep.",
      "F: Ugh, your food didn't sit right. It'll pass.",
      "U: Sit right? What is that?",
      "F: It made your stomach feel bad. You're on the mend.",
      "U: Yes, I am okay now.",
    ),
  );
  const review = await reviewCall(
    db,
    new PretendClerk(NO_NOTES, {
      ...NO_LANGUAGE,
      summary: "체한 이야기를 했어요.",
      stuck: [phrase("체했어", "… didn't sit right"), phrase("배가 아팠어", "my stomach hurt")],
      missed: [
        phrase("your food didn't sit right", "sit right"),
        phrase("It'll pass", "it'll pass"),
        phrase("You're on the mend", "on the mend"),
        phrase("You're cooked", "cooked"),
      ],
      better: [
        { quote: "I ate too much", sounds: "odd", say: "I ate too much." },
        { quote: "so I couldn't sleep", sounds: "odd", say: "so I was up all night" },
      ],
    }),
    call.id,
  );
  assert.deepEqual(
    review.stuck.map(({ say }) => say),
    ["… didn't sit right"],
  );
  assert.deepEqual(
    review.missed.map(({ say }) => say),
    ["sit right"],
  );
  assert.deepEqual(
    review.better.map(({ say }) => say),
    ["so I was up all night"],
  );
  assert.equal(await stageOf("… didn't sit right"), "heard");
  assert.deepEqual((await callWithId(db, call.id)).review, review);
});

test("맞장구나 머뭇거리는 소리는 막힌 말로 치지 않는다", async () => {
  const nods = ["아, 오...", "오케이.", "음... 네.", "It was, 음, good"];
  const stucks = ["음, 그게 체했어", "Today I was going to..."];
  await finishWith(lines(...[...nods, ...stucks].flatMap((text) => ["F: So?", `U: ${text}`])));
  const stuck = [...nods, ...stucks].map((quote) => phrase(quote, "oh, okay"));
  const clerk = new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, stuck });
  const review = await reviewCall(db, clerk, call.id);
  assert.deepEqual(
    review.stuck.map(({ quote }) => quote),
    stucks,
  );
});

test("문장부호만 다른 표현은 새로 만들지 않고 이미 있는 것에 기록한다", async () => {
  await finishWith(lines("F: Are you coming?", "U: Maybe, but 날씨 봐서 I will tell you later."));
  const stuck = [phrase("날씨 봐서", "it depends on")];
  await reviewCall(db, new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, stuck }), call.id);
  const met = (await progressOf(db, minjun)).filter(({ lastMetAt }) => lastMetAt);
  assert.deepEqual(
    met.map(({ expression: { say, personId } }) => [say, personId]),
    [["It depends on …", null]],
  );
});

test("이 이야기에만 맞는 말과 수준에 안 맞는 말은 피드백에만 쓰고 연습할 표현으로 삼지 않는다", async () => {
  await addClue(db, minjun.id, { from: "test", value: 2.5, at: PICKED_UP_AT });
  await finishWith(
    lines(
      "F: I'm swamped, so let's play it by ear.",
      "U: What does it mean? My 고양이 ate my dinner, 캡틴이 대장이네. I was 억울해. 할머니가 오셔서 못 갔어.",
    ),
  );
  const stuck = [
    phrase("고양이", "my cat", { hard: "beginner" }),
    phrase("캡틴이 대장이네", "Captain's the boss", { again: false }),
    phrase("억울해", "it's so unfair", { hard: "idiom" }),
    phrase("할머니가 오셔서 못 갔어", "my grandma came so I couldn't make it"),
  ];
  const missed = [
    phrase("I'm swamped", "swamped", { hard: "fluent" }),
    phrase("let's play it by ear", "play it by ear", { hard: "idiom" }),
  ];
  const clerk = new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, stuck, missed });
  const review = await reviewCall(db, clerk, call.id);
  assert.equal(review.stuck.length, 4);
  const own = (await progressOf(db, minjun)).filter(
    ({ expression, lastMetAt }) => expression.personId && lastMetAt,
  );
  assert.deepEqual(
    own.map(({ expression }) => expression.say),
    ["it's so unfair"],
  );
  // 기본 목록에 "I'm swamped"가 있어서 같은 말을 새로 만들지 않아요.
  assert.equal(await stageOf("I'm swamped"), "heard");
});

/** 친구가 한 어려운 말에 사용자가 이렇게 대답한 통화를 되짚어요. 모델은 늘 못 알아들었다고 해요. */
async function reviewReply(reply: string) {
  const missed = [phrase("I'm swamped", "swamped")];
  // 사용자가 거의 말하지 않은 통화는 되짚지 않아서, 뒤에 한 말도 넣어요.
  const after = ["F: I mean I'm busy.", "U: Oh I see. I am very busy this week too."];
  call = await addCall(db, call);
  await finishWith(lines("F: I'm swamped this week.", `U: ${reply}`, ...after));
  return reviewCall(db, new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, missed }), call.id);
}

test("못 알아들었다는 말은 여러 가지로 해도 알아본다", async () => {
  const replies = [
    "Swamp? I had a long day too.",
    "Swamped... I don't know what that means.",
    "Swamped, I never heard that word.",
    "Oh, I did not get that. It is hard for me.",
    "Uh, I cannot understand. It is hard for me.",
    "Um, I don't get what you mean.",
    "Hmm, I do not know that word.",
    "Hmm, I don't know what is that.",
    "What does that word mean? It is hard for me.",
    "What that means? It is hard for me.",
    "Swamped... what does it means?",
    "What do you mean by that? I am not sure.",
    "Hmm, what is the meaning of that?",
    "Oh, I don't know the meaning of that.",
    "Sorry, what? It is too noisy here.",
    "Pardon me? It is hard for me.",
    "Uh... I'm not sure what you said there.",
    "Swamped라니 그게 뭐야, 어렵다.",
    "그거 뭐지? 어렵다.",
    "Swamped... 무슨 뜻인지 모르겠어.",
    "모르는 단어야, 어렵다.",
    "처음 듣는 말이야, 어렵다.",
    "잠깐, 나 못알아들었어.",
    "아 미안, 나 방금 그 말 이해를 못 했어.",
  ];
  for (const reply of replies) {
    const review = await reviewReply(reply);
    assert.equal(review.missed.length, 1, reply);
    // 되물으면서 따라 한 말은 쓴 것이 아니에요.
    assert.ok(!review.used.some(({ say }) => say === "I'm swamped"), reply);
  }
});

test("비슷하게 들려도 되물은 것이 아니면 못 알아들은 말로 적지 않는다", async () => {
  const replies = [
    "음 뭐지, I went to the store after work.",
    "그 뭐지, the thing for cooking rice.",
    "음 그게 뭐지, the machine for cooking rice.",
    "처음 들어간 회사에서 I worked too much.",
    "우리 팀장님은 이해를 못 해, really.",
    "Sorry, I was late. What did you eat?",
    "I'm sorry to hear that. I was tired too.",
    "Oh no. What are you doing about it?",
    "Me too. I didn't get the job I wanted.",
    "Same here. I didn't get it in time.",
    "I'm not sure what you want for your birthday.",
    "Sorry, what time is it there now?",
    "That's too bad. What does your boss say?",
  ];
  for (const reply of replies) assert.equal((await reviewReply(reply)).missed.length, 0, reply);
});

test("틀리게 쓴 표현은 스스로 쓴 것으로 치지 않는다", async () => {
  await finishWith(lines("F: How was it?", "U: I ended up to go home early because of the rain."));
  const review = await reviewCall(
    db,
    new PretendClerk(NO_NOTES, { ...NO_LANGUAGE, misused: [1] }),
    call.id,
  );
  assert.equal(review.used[0]?.isRight, false);
  assert.equal(await stageOf("I always end up …ing"), "helped");
});

test("영어로 한 말이 충분히 모일 때마다 수준을 짐작하고, 다시 되짚어도 두 번 세지 않는다", async () => {
  const clerk = new PretendClerk(NO_NOTES, NO_LANGUAGE);
  const talked = async (times: number, day: number) => {
    call = await addCall(db, call);
    const at = new Date(PICKED_UP_AT.getTime() + day * 86_400_000);
    const line = "U: I went to the park with my old friend and we ate lunch there.";
    const transcript = lines(...Array(times).fill(["F: And then?", line]).flat());
    await changeCall(db, call.id, { transcript, pickedUpAt: at, endedAt: at });
    const review = await reviewCall(db, clerk, call.id);
    assert.deepEqual(await reviewCall(db, clerk, call.id), review);
    return (await levelHistory(db, minjun.id)).map(({ words }) => words);
  };
  assert.deepEqual(await talked(4, 0), []);
  assert.deepEqual(await talked(4, 2), [112], "두 통을 합치면 짐작할 만해요");
  assert.deepEqual(await talked(4, 4), [112], "이미 센 통화는 다시 세지 않아요");
  assert.deepEqual(await talked(10, 6), [112, 196]);
});

test("늦게 되짚은 통화에, 그 뒤에 한 통화의 말까지 넣어 세지 않는다", async () => {
  const ids = [];
  for (const day of [0, 1]) {
    const at = new Date(PICKED_UP_AT.getTime() + day * 86_400_000);
    const line = "U: I went to the park with my old friend and we ate lunch there.";
    const transcript = lines(...Array(8).fill(["F: And then?", line]).flat());
    const { id } = await addCall(db, call);
    await changeCall(db, id, { transcript, pickedUpAt: at, endedAt: at });
    ids.push(id);
  }
  const clerk = new PretendClerk(NO_NOTES, NO_LANGUAGE);
  for (const id of ids) await reviewCall(db, clerk, id);
  const words = (await levelHistory(db, minjun.id)).map((one) => one.words);
  assert.deepEqual(words, [112, 112]);
});

test("거의 말하지 않은 통화는 모델에게 묻지 않고, 한국어로만 말한 통화는 묻는다", async () => {
  await finishWith(lines("F: Hello?", "U: 바빠."));
  const clerk = new PretendClerk(NO_NOTES, NO_LANGUAGE);
  const review = await reviewCall(db, clerk, call.id);
  assert.equal(clerk.forms.length, 0);
  assert.equal(review.talk.koreanTurns, 1);
  await finishWith(lines("F: Hello?", "U: 어제 이사했는데 짐이 너무 많아서 아직 반도 못 풀었어."));
  await reviewCall(db, clerk, call.id);
  assert.equal(clerk.forms.length, 2);
});

test("누가 얼마나 말했는지 센다", () => {
  const talk = talkIn(
    lines(
      "F: Hey, you there?",
      "U: Yes.",
      "N: [They went quiet.]",
      "U: 음 I am here. You?",
      "F: Good.",
    ),
  );
  assert.deepEqual(talk, {
    words: 5,
    turns: 1,
    longest: 5,
    share: 6 / 10,
    koreanTurns: 1,
    questions: 1,
  });
});
