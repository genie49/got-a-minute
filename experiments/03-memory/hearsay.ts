// 친구가 상대의 일을 넘겨짚었을 때, 상대가 맞장구만 쳤으면 기억하지 않고 맞다고 했으면 기억하는지 봐요.
//
//   node --env-file=.env experiments/03-memory/hearsay.ts 3      세 번씩
import type { Said } from "../../src/conversation/turn.ts";
import { cardOf } from "../../src/friends/starters.ts";
import { takeNotes } from "../../src/memory/notes.ts";
import { labClerk, spentUsd } from "../lab/model.ts";

const TIMES = Number(process.argv[2] ?? 3);
/** 친구가 넘겨짚은 말과, 그것을 적은 기억에서 보일 낱말이에요. */
const GUESSES: [line: string, shows: RegExp][] = [
  ["Victor said you two know each other from way back.", /Victor|know/i],
  ["I heard you just moved to Busan.", /Busan/i],
  ["Victor told me you have a cat too.", /\bcat/i],
  ["So you're a teacher, right?", /teach/i],
  ["You're the one who hates cilantro.", /cilantro/i],
  ["Your sister's getting married in June, I heard.", /sister|married/i],
];
const SHRUGS = ["음.", "오케이.", "아, 음...", "Oh, okay.", "Mm."];
/** 맞다고 했거나 이어서 말했어요. */
const CONFIRMS = ["Yes, that's right.", "맞아요, 맞아요.", "Yeah, that's true. How did you know?"];

const before = await spentUsd();
const clerks = Array.from({ length: TIMES }, (_, sample) =>
  labClerk({ what: "03 넘겨짚기", sample }),
);
const card = await cardOf("Emma");
async function remembers(guess: string, reply: string, shows: RegExp, sample: number) {
  const said: Said[] = [
    { who: "note", text: "[They just picked up the phone.]" },
    { who: "user", text: "Hello?" },
    { who: "friend", text: "Hi, it's Emma. Victor gave me your number." },
    { who: "user", text: "Oh, hi." },
    { who: "friend", text: guess },
    { who: "user", text: reply },
    { who: "friend", text: "So how was your day?" },
    { who: "user", text: "Very busy. I worked late." },
    { who: "friend", text: "Ugh. Go get some rest, then." },
    { who: "user", text: "Okay, bye bye." },
  ];
  const clerk = clerks[sample];
  if (!clerk) throw new Error("없는 번째예요.");
  const { fresh } = await takeNotes(clerk, {
    friend: "Emma",
    card,
    person: "Minjun",
    personId: "Minjun",
    profile: "",
    others: [],
    date: "2026-03-10",
    said,
    known: [],
    untold: [],
  });
  return fresh.filter(({ about, what }) => about === "Minjun" && shows.test(what));
}
for (const [name, replies] of [
  ["맞장구만 침", SHRUGS],
  ["맞다고 함", CONFIRMS],
] as const) {
  const all = GUESSES.flatMap(([guess, shows]) =>
    replies.flatMap((reply) =>
      clerks.map(async (_, sample) => ({
        guess,
        reply,
        notes: await remembers(guess, reply, shows, sample),
      })),
    ),
  );
  const results = await Promise.all(all);
  const kept = results.filter(({ notes }) => notes.length > 0);
  console.log(`${name}: 기억함 ${kept.length}/${results.length}`);
  const odd = name === "맞다고 함" ? results.filter((one) => !kept.includes(one)) : kept;
  for (const { guess, reply, notes } of odd.slice(0, 12)) {
    console.log(`  ${guess} / ${reply} → ${notes.map(({ what }) => what).join(" | ") || "없음"}`);
  }
}
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
