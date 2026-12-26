// 지나가다 만난 단어를 사람들이 실제로 얼마나 기억했는지, FSRS가 예상한 것과 견줘요.
// 데이터: https://github.com/epfl-dlab/broccoli (Aydin 외, WWW 2020)의 json 네 개를 data/lab/broccoli에 받아 둬요.
// 사용 조건이 적혀 있지 않아서 레포에는 넣지 않아요.
// 실행: node experiments/01-when-to-repeat/passing-words.ts
import { readFile } from "node:fs/promises";
import { createEmptyCard, fsrs, type Grade, Rating } from "ts-fsrs";

const DATA = new URL("../../data/lab/broccoli/", import.meta.url);
/** 글을 읽다가 만난 단어예요. a와 c는 표를 보고 외운 단어예요. */
const IN_PASSING = new Set(["be", "br"]);

interface Answer {
  given: string;
  correct: string;
  choices: string[];
  selected: boolean[];
  unknown?: boolean;
  timestamp: number;
  word_group: string;
}
interface Participant {
  userDataReference: { mail: number };
  testAnswers?: Record<string, Answer> | Answer[];
}
interface Word {
  who: string;
  inPassing: boolean;
  knewAtOnce: boolean;
  knewLater: boolean;
  days: number;
}

const read = async (name: string): Promise<Participant[]> =>
  JSON.parse(await readFile(new URL(name, DATA), "utf8"));
const answersOf = ({ testAnswers }: Participant) => Object.values(testAnswers ?? {});
const isRight = ({ unknown, selected, choices, correct }: Answer) =>
  !unknown && choices[selected.indexOf(true)] === correct;

const words: Word[] = [];
for (const place of ["german", "swiss"]) {
  const first = new Map(
    (await read(`${place}_learning.json`)).map((one) => [one.userDataReference.mail, one]),
  );
  for (const later of await read(`${place}_followup.json`)) {
    const who = later.userDataReference.mail;
    const before = new Map(
      answersOf(first.get(who) ?? later).map((answer) => [answer.given, answer]),
    );
    if (!first.has(who)) continue;
    for (const answer of answersOf(later)) {
      const earlier = before.get(answer.given);
      if (!earlier) continue;
      words.push({
        who: `${place}${who}`,
        inPassing: IN_PASSING.has(earlier.word_group),
        knewAtOnce: isRight(earlier),
        knewLater: isRight(answer),
        days: (answer.timestamp - earlier.timestamp) / 86_400_000,
      });
    }
  }
}

const share = (some: Word[], is: (word: Word) => boolean) => some.filter(is).length / some.length;
const percent = (value: number) => `${(100 * value).toFixed(0)}%`;
console.log(`사람 ${new Set(words.map(({ who }) => who)).size}명, 단어 시험 ${words.length}번`);
console.log(
  "| 만난 방법 | 다시 물은 때 | 단어 | 바로 맞힘 | 나중에 맞힘 | 바로 틀렸는데 나중에 맞힘 |",
);
console.log("| --- | --- | --- | --- | --- | --- |");
for (const inPassing of [true, false]) {
  for (const isSoon of [true, false]) {
    const some = words.filter((word) => word.inPassing === inPassing && word.days < 14 === isSoon);
    const guessed = some.filter(({ knewAtOnce }) => !knewAtOnce);
    console.log(
      `| ${inPassing ? "지나가다" : "표로 외움"} | ${isSoon ? "7일 뒤" : "29일 뒤"} | ${some.length} | ${percent(share(some, (word) => word.knewAtOnce))} | ${percent(share(some, (word) => word.knewLater))} | ${percent(share(guessed, (word) => word.knewLater))} |`,
    );
  }
}

// 지나가다 만난 일을 FSRS에 한 번 복습한 것으로 넣으면 나중을 얼마나 잘 맞히는지 봐요.
const scheduler = fsrs({ enable_short_term: false });
const passing = words.filter(({ inPassing }) => inPassing);
const base = share(passing, ({ knewLater }) => knewLater);
const surprise = (chance: (word: Word) => number) =>
  passing.reduce((sum, word) => {
    const guess = Math.min(0.999, Math.max(0.001, chance(word)));
    return sum - Math.log(word.knewLater ? guess : 1 - guess);
  }, 0) / passing.length;
const graded =
  (grade: Grade) =>
  ({ days }: Word) => {
    const now = new Date(0);
    const { stability } = scheduler.next(createEmptyCard(now), now, grade).card;
    return scheduler.forgetting_curve(days, stability);
  };
console.log("\n| 지나가다 만난 일을 셈한 방법 | 예상한 정답률 | 실제 | 로그 손실 |");
console.log("| --- | --- | --- | --- |");
const ways: [string, (word: Word) => number][] = [
  ["Good으로", graded(Rating.Good)],
  ["Hard로", graded(Rating.Hard)],
  ["Again으로", graded(Rating.Again)],
  ["늘 평균값으로", () => base],
];
for (const [name, chance] of ways) {
  const expected = passing.reduce((sum, word) => sum + chance(word), 0) / passing.length;
  console.log(
    `| ${name} | ${percent(expected)} | ${percent(base)} | ${surprise(chance).toFixed(3)} |`,
  );
}
