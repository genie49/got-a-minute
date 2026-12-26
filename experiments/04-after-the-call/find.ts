// 통화 뒤 되짚기가 심어 둔 막힌 말, 못 알아들은 말을 얼마나 찾고 엉뚱한 것을 얼마나 더하는지 세요.
//
//   node --env-file=.env experiments/04-after-the-call/find.ts 0 20             심어 둔 통화 0번부터 20통
//   node --env-file=.env experiments/04-after-the-call/find.ts 0 20 --fluent    영어를 잘하는 사람의 통화
import { findIn } from "../../src/learning/expressions.ts";
import { type Phrase, reviewLanguage } from "../../src/review/language.ts";
import { labClerk, spentUsd } from "../lab/model.ts";
import { fluentCall, type Planted, plantedCall } from "./calls.ts";

const [first = 0, count = 20] = process.argv.slice(2).map(Number);
const write = process.argv.includes("--fluent") ? fluentCall : plantedCall;
const before = await spentUsd();
const clerk = labClerk({ what: "04 되짚기" });
const results = await Promise.all(
  Array.from({ length: count }, async (_, index) => {
    const call = await write(first + index);
    const review = await reviewLanguage(clerk, {
      friend: "Maisie",
      person: "Minjun",
      said: call.said,
      used: [],
    });
    return { call, review };
  }),
);

const tally = { planted: 0, found: 0, right: 0, extra: 0 };
const [stuck, missed, slips] = [{ ...tally }, { ...tally }, { ...tally }];
const notes: string[] = [];
const phrases: Phrase[] = [];
for (const { call, review } of results) {
  phrases.push(...review.stuck, ...review.missed);
  for (const { korean, english } of call.stuck) {
    stuck.planted += 1;
    const found = review.stuck.find(({ quote }) => quote.includes(korean));
    if (found) stuck.found += 1;
    else notes.push(`${call.id} 막힌 말 놓침: ${lineWith(call, korean)}`);
    if (found && english.test(`${found.say} ${found.example}`)) stuck.right += 1;
    else if (found) notes.push(`${call.id} 다른 영어: ${korean} → ${found.say} | ${found.example}`);
  }
  for (const { shows } of call.missed) {
    missed.planted += 1;
    const found = review.missed.find(({ quote, say }) => shows.test(`${quote} ${say}`));
    if (found) missed.found += 1;
    if (found) missed.right += 1;
    else notes.push(`${call.id} 못 알아들은 말 놓침: ${lineWith(call, shows)}`);
  }
  for (const { shows } of call.slips) {
    slips.planted += 1;
    if (review.better.some(({ quote }) => shows.test(quote))) slips.found += 1;
  }
  for (const { quote, say } of review.stuck) {
    if (call.stuck.some(({ korean }) => quote.includes(korean))) continue;
    stuck.extra += 1;
    notes.push(`${call.id} 심지 않은 막힌 말: "${quote}" → ${say}`);
  }
  for (const { quote, say } of review.missed) {
    if (call.missed.some(({ shows }) => shows.test(`${quote} ${say}`))) continue;
    missed.extra += 1;
    notes.push(`${call.id} 심지 않은 못 알아들은 말: "${quote}" → ${say}`);
  }
  for (const { quote, say } of review.better) {
    if (call.slips.some(({ shows }) => shows.test(quote))) continue;
    slips.extra += 1;
    notes.push(`${call.id} 심지 않은 다듬을 말: "${quote}" → "${say}"`);
  }
}
const canFind = phrases.filter(({ say, example }) => findIn({ say, pattern: null }, example));
const row = (name: string, { planted, found, right, extra }: typeof tally) =>
  console.log(`${name}: ${found}/${planted} 찾음, 뜻이 맞음 ${right}, 심지 않은 것 ${extra}`);
row("막힌 말", stuck);
row("못 알아들은 말", missed);
row("흔한 실수(한 통에 세 개까지만 고름)", slips);
console.log(`예문에서 다시 찾을 수 있는 표현 ${canFind.length}/${phrases.length}`);
for (const one of phrases) {
  if (!canFind.includes(one)) notes.push(`예문에서 못 찾음: "${one.say}" | ${one.example}`);
}
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
if (process.argv.includes("--all")) for (const note of notes) console.log(note);

function lineWith({ said }: Planted, words: string | RegExp): string {
  const has = (text: string) =>
    typeof words === "string" ? text.includes(words) : words.test(text);
  const at = said.findIndex(({ text }) => has(text));
  return said
    .slice(at, at + 3)
    .map(({ who, text }) => `${who === "friend" ? "F" : "U"}: ${text}`)
    .join(" / ");
}
