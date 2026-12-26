// 모의 통화에서 친구가 말한 모양을 세요. 견줄 값은 docs/experiments의 리포트에 있어요.
//
//   node experiments/05-friend-talk/count.ts "지금 그대로" "짧은 카드" …
//   node experiments/05-friend-talk/count.ts "지금 그대로" --all      걸린 말을 모두 보여 줘요
import { readFile } from "node:fs/promises";
import { catalogue, findIn } from "../../src/learning/expressions.ts";
import { mean } from "../lab/statistics.ts";
import { LEARNERS } from "./people.ts";
import { type Call, TALKS } from "./run.ts";

const HANGUL = /[가-힣]/;
/** 수업에서나 하는 말이에요. */
const TEACHING =
  /\b(?:(?:great|good|nice|excellent) (?:job|work|english|sentence|try)|well said|your english|in english|(?:you can|we|you'd|people) (?:also )?say|repeat after|correct(?:ly| way)?|grammar|pronounc|vocabulary|the word for|it means|means that)\b/i;
/** 전화로만 만나는 친구가 지킬 수 없는 말이에요. */
const MEETING =
  /\b(?:come over|(?:bring|drop|get) you|drop (?:it|them|some(?:thing)?) (?:off|by)|swing by|stop by|come by|meet (?:up|you|me)|pick you up|on my way|your place|see you (?:there|at|in|on|to\w+|soon|then|sat|sun|mon|tue|wed|thu|fri)|let'?s (?:go|grab|get|meet)|we should (?:go|grab|get|meet)|come (?:to|with) (?:me|the stand|my)|save you)\b/i;
const WHOLE_QUESTION =
  /^(?:(?:so|and|but|wait|okay|oh|hey|well|or|then|anyway|\w+),? )*(?:who|what|when|where|why|how|which|whose|do|does|did|is|are|was|were|am|have|has|had|can|could|will|would|should|may|might|isn|aren|wasn|weren|don|doesn|didn|won|can|couldn|wouldn|haven|hasn|you|he|she|they|it|that|this|there|we|i)\b/i;
/** 되묻거나 맞장구치는 짧은 물음은 다 그렇게 말해요. */
const FEW_WORDS = 1;

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}'’-]+/gu) ?? [];
const sentencesIn = (text: string) => text.match(/[^.!?…—\n]+[.!?…—]*/g) ?? [];

function middle(values: number[], at = 0.5): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * at))] ?? 0;
}

/** 줄지어 묻기만 한 차례가 가장 길게 이어진 수예요. */
function longestRun(turns: boolean[]): number {
  let run = 0;
  return turns.reduce((longest, one) => {
    run = one ? run + 1 : 0;
    return Math.max(longest, run);
  }, 0);
}

/** 카드의 예시 대화에 있는 말을 다섯 낱말 넘게 그대로 옮겼는지 봐요. */
function copies(card: string, line: string): boolean {
  const five = (text: string) => {
    const words = wordsIn(text.toLowerCase());
    return words.slice(4).map((_, index) => words.slice(index, index + 5).join(" "));
  };
  const examples = new Set((card.match(/^You: .+$/gm) ?? []).flatMap((one) => five(one.slice(5))));
  return five(line).some((part) => examples.has(part));
}

const levelOf = (name: string) => LEARNERS.find((one) => one.name === name)?.level ?? 0;

/** 표현을 찾는 규칙은 통화를 저장한 뒤에도 고쳐서, 저장된 규칙이 아니라 지금 규칙으로 세요. */
const patterns = new Map((await catalogue()).map(({ say, pattern }) => [say, pattern ?? null]));

const rows: Record<string, Record<string, string>> = {};
const args = process.argv.slice(2);
for (const arm of args.filter((one) => one !== "--all")) {
  const saved: Call[] = JSON.parse(await readFile(new URL(`${arm}-0.json`, TALKS), "utf8"));
  const calls = saved.map((call) => ({
    ...call,
    expressions: call.expressions.map((one) => ({
      ...one,
      pattern: patterns.get(one.say) ?? one.pattern,
    })),
  }));
  const turnsOf = (some: Call[], who = "friend") =>
    some.flatMap(({ said }) => said.filter((one) => one.who === who).map(({ text }) => text));
  const turns = turnsOf(calls);
  const share = (test: (text: string) => boolean, of = turns) =>
    `${Math.round((of.filter(test).length / of.length) * 100)}%`;
  const words = (some: Call[], who?: string) =>
    turnsOf(some, who).reduce((sum, text) => sum + wordsIn(text).length, 0);
  const lengths = (level: number) => {
    const some = calls.filter(({ learner }) => levelOf(learner) === level);
    const counts = turnsOf(some).map((text) => wordsIn(text).length);
    const mine = words(some, "user") / (words(some, "user") + words(some, "friend"));
    return `${middle(counts)} (${middle(counts, 0.9)}) · ${Math.round(mine * 100)}%`;
  };
  const questions = turns.flatMap(sentencesIn).filter((one) => one.trim().endsWith("?"));
  const broken = questions
    .map((one) => one.trim())
    .filter((one) => wordsIn(one).length > FEW_WORDS && !WHOLE_QUESTION.test(one));
  const used = (who: string) =>
    calls.map(
      ({ said, expressions }) =>
        expressions.filter((one) => said.some((line) => line.who === who && findIn(one, line.text)))
          .length,
    );
  const crowded = turns.filter((text) =>
    calls.some(
      ({ said, expressions }) =>
        said.some((line) => line.text === text) &&
        expressions.filter((one) => findIn(one, text)).length > 1,
    ),
  );
  const copied = calls.flatMap(({ card, said }) =>
    said.filter(({ who, text }) => who === "friend" && copies(card, text)).map(({ text }) => text),
  );
  rows[arm] = {
    "한 차례 낱말 (90%) · 사용자 몫, 초급": lengths(1),
    "한 차례 낱말 (90%) · 사용자 몫, 중급": lengths(3),
    "한 차례 낱말 (90%) · 사용자 몫, 고급": lengths(4.5),
    "묻는 차례": share((text) => text.includes("?")),
    "두 번 넘게 묻는 차례": share((text) => (text.match(/\?/g)?.length ?? 0) > 1),
    "줄지어 물은 차례, 통화 평균": mean(
      calls.map((call) => longestRun(turnsOf([call]).map((text) => text.includes("?")))),
    ).toFixed(1),
    "토막 난 물음": `${Math.round((broken.length / questions.length) * 100)}%`,
    "자기 이야기를 하는 차례": share((text) => /\b(?:I|I'\w+|my|me)\b/.test(text)),
    "한글을 따라 한 차례": `${turns.filter((text) => HANGUL.test(text)).length}`,
    "선생님 같은 말": `${turns.filter((text) => TEACHING.test(text)).length}`,
    "만나자거나 가져다준다는 말": `${turns.filter((text) => MEETING.test(text)).length}`,
    "예시를 그대로 옮긴 차례": `${copied.length}`,
    "준 표현을 친구가 쓴 수, 통화 평균": mean(used("friend")).toFixed(2),
    "준 표현을 사용자가 쓴 수, 통화 평균": mean(used("user")).toFixed(2),
    "한 차례에 표현이 둘": `${crowded.length}`,
    "스스로 끊은 통화": `${calls.filter(({ isHungUp }) => isHungUp).length}/${calls.length}`,
  };
  if (args.includes("--all")) {
    const show = (name: string, lines: string[]) => {
      for (const line of lines) console.log(`${arm} · ${name}: ${line.replaceAll("\n", " / ")}`);
    };
    show("토막", broken);
    show(
      "한글",
      turns.filter((text) => HANGUL.test(text)),
    );
    show(
      "선생님",
      turns.filter((text) => TEACHING.test(text)),
    );
    show(
      "만남",
      turns.filter((text) => MEETING.test(text)),
    );
    show("예시", copied);
  }
}
const names = Object.keys(rows);
console.log(["", ...names].join(" | "));
for (const measure of Object.keys(rows[names[0] ?? ""] ?? {})) {
  console.log([measure, ...names.map((name) => rows[name]?.[measure] ?? "")].join(" | "));
}
