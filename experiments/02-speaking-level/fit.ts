import { type Clue, follow } from "../../src/learning/level.ts";
import { measure, type Speech } from "../../src/learning/speech.ts";
import {
  type Linear,
  mean,
  predict,
  ridge,
  seeded,
  variance,
  weightedKappa,
} from "../lab/statistics.ts";
import { interviews } from "./interviews.ts";

const FEATURES = ["turn", "variety", "joining", "past", "softening"] as const;
type Feature = (typeof FEATURES)[number];
type Style = "verbatim" | "tidied";

/** SST 등급을 우리 눈금으로 옮겨요. SST를 만든 곳이 밝힌 ACTFL 등급과의 관계를 따랐어요. */
const SCALE = [0, 0, 0.5, 1, 1.75, 2.25, 2.75, 3.25, 4, 5];
const SSTS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
/** 배울 때 쓰는 토막의 길이예요. 통화 한 번에 이쯤은 말해요. */
const LEARN_FROM = 150;
const FOLDS = 10;
const DRAWS = 200;
const PER_LEVEL = 30;

const people = await interviews();
const random = seeded(7);
const shuffled = <T>(list: T[]) =>
  list
    .map((value) => ({ value, order: random() }))
    .toSorted((a, b) => a.order - b.order)
    .map(({ value }) => value);
const everyone = [...people.keys()];
const withSst = (sst: number) => everyone.filter((person) => people[person]?.sst === sst);

/** 등급마다 고르게 열 묶음으로 나눠서, 한 묶음을 맞힐 때는 나머지 아홉으로만 배워요. */
const foldOf = new Map(
  SSTS.flatMap((sst) => shuffled(withSst(sst)).map((person, turn) => [person, turn % FOLDS])),
);
const levelOf = (person: number) => SCALE[people[person]?.sst ?? 0] ?? 0;
const evenly = new Map(SSTS.flatMap((sst) => withSst(sst).map((p, _, all) => [p, 1 / all.length])));
/** 등급마다 같은 수로 뽑은 사람들이에요. 4등급이 38%라 그대로 재면 늘 4라고만 해도 잘 맞혀요. */
const draws = Array.from({ length: DRAWS }, () =>
  SSTS.slice(1).flatMap((sst) => shuffled(withSst(sst)).slice(0, PER_LEVEL)),
);

/** 낱말이 이만큼 모일 때마다 끊은 토막들이에요. 토막 하나를 통화 한 번으로 봐요. */
function pieces(person: number, words: number, style: Style = "tidied"): Speech[] {
  const cut: string[][] = [[]];
  let said = 0;
  for (const turn of people[person]?.[style] ?? []) {
    cut.at(-1)?.push(turn);
    said += turn.split(/\s+/).length;
    if (said < words) continue;
    cut.push([]);
    said = 0;
  }
  const whole = cut.length > 1 ? cut.slice(0, -1) : cut;
  return whole.map((turns) => measure(turns)).filter((speech) => speech !== undefined);
}

/** 이 사람들의 토막으로 배운 식이에요. 사람마다, 등급마다 같은 무게를 줘요. */
function learn(from: number[], features: readonly Feature[]): Linear {
  const examples = from.flatMap((person) =>
    pieces(person, LEARN_FROM).map((speech, _, all) => ({
      row: features.map((feature) => speech[feature]),
      level: levelOf(person),
      weight: (evenly.get(person) ?? 0) / all.length,
    })),
  );
  const rows = examples.map(({ row }) => row);
  const weights = examples.map(({ weight }) => weight);
  const levels = examples.map(({ level }) => level);
  const model = ridge(rows, levels, weights);
  // 회귀는 높은 값을 낮게, 낮은 값을 높게 맞히는 버릇이 있어서 눈금을 다시 펴요.
  const guessed = rows.map((row) => predict(model, row));
  const shrunk = ridge(
    levels.map((level) => [level]),
    guessed,
    weights,
    0,
  );
  const slope = shrunk.weights[0] ?? 1;
  return {
    base: (model.base - shrunk.base) / slope,
    weights: model.weights.map((weight) => weight / slope),
  };
}

/** 자기가 들어 있지 않은 묶음으로 배운 식으로 맞혀요. */
function teacher(features: readonly Feature[] = FEATURES) {
  const models = Array.from({ length: FOLDS }, (_, fold) =>
    learn(
      everyone.filter((person) => foldOf.get(person) !== fold),
      features,
    ),
  );
  return (person: number, speech: Speech | undefined) =>
    predict(
      models[foldOf.get(person) ?? 0] ?? { base: 0, weights: [] },
      features.map((feature) => speech?.[feature] ?? 0),
    );
}

function row(name: string, guessOf: (person: number) => number): string {
  const guesses = new Map(everyone.map((person) => [person, guessOf(person)]));
  const guess = (person: number) => guesses.get(person) ?? 0;
  const off = (person: number) => Math.abs(guess(person) - levelOf(person));
  const over = (score: (draw: number[]) => number) => mean(draws.map(score));
  return `| ${[
    name,
    over((draw) => weightedKappa(draw.map(levelOf), draw.map(guess))).toFixed(2),
    over((draw) => mean(draw.map(off))).toFixed(2),
    percent(over((draw) => mean(draw.map((person) => (off(person) <= 1 ? 1 : 0))))),
    percent(mean(everyone.map((person) => (off(person) <= 1 ? 1 : 0)))),
  ].join(" | ")} |`;
}

const percent = (share: number) => `${(100 * share).toFixed(0)}%`;
const fiveWays = teacher();
const byLength = teacher(["turn"]);

console.log("## 한 번 말한 것으로\n");
console.log("| 본 것 | κ | 평균 오차 | 1 안 | 1 안 (실제 분포) |\n| --- | --- | --- | --- | --- |");
for (const words of [100, 200, 400]) {
  const first = (style: Style) => (person: number) => pieces(person, words, style)[0];
  const [tidied, verbatim] = [first("tidied"), first("verbatim")];
  console.log(row(`${words}낱말, 한 차례 길이만`, (person) => byLength(person, tidied(person))));
  console.log(row(`${words}낱말, 다섯 가지`, (person) => fiveWays(person, tidied(person))));
  console.log(
    row(`${words}낱말, 더듬은 말까지 다 적은 글에`, (person) => fiveWays(person, verbatim(person))),
  );
}

console.log("\n## 흔들리는 정도\n");
for (const words of [50, 100, 200, 300]) {
  const several = everyone
    .map((person) => ({ person, said: pieces(person, words) }))
    .filter(({ said }) => said.length >= 2)
    .map(({ person, said }) => ({
      person,
      guesses: said.map((one) => fiveWays(person, one)),
      said,
    }));
  const within = mean(several.map(({ guesses }) => variance(guesses)));
  const apart = several.map(({ person, guesses }) => mean(guesses) - levelOf(person));
  const share = mean(several.map(({ guesses }) => 1 / guesses.length));
  const habit = Math.sqrt(Math.max(0, variance(apart) - within * share));
  const average = mean(several.flatMap(({ said }) => said.map((one) => one.words)));
  console.log(
    `${average.toFixed(0)}낱말씩: ${several.length}명, 통화마다 분산 ${within.toFixed(2)}, 말버릇 ${habit.toFixed(2)}`,
  );
}

console.log("\n## 여러 통화를 합치면 (100낱말씩, 모자라면 있는 만큼)\n");
const HEADER =
  "| 방법 | κ | 평균 오차 | 1 안 | 1 안 (실제 분포) | give 안 (실제 분포) |\n| --- | --- | --- | --- | --- | --- |";
const guesses = everyone.map((person) =>
  pieces(person, 100).map((speech) => ({ value: fiveWays(person, speech), words: speech.words })),
);
const START = new Date("2026-01-01T00:00:00Z").getTime();
const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/** 통화마다 하루씩 지난 것으로 보고 우리 코드에 차례로 넣어요. */
function followed(calls: number, before: (person: number) => Clue[] = () => []) {
  const levels = everyone.map((person) => {
    const talked = (guesses[person] ?? [])
      .slice(0, calls)
      .map(
        (guess, day): Clue => ({ ...guess, from: "call", at: new Date(START + day * 86_400_000) }),
      );
    return follow([...before(person), ...talked]).at(-1) ?? { value: 0, give: 0 };
  });
  const covered = everyone.map((person) => {
    const { value = 0, give = 0 } = levels[person] ?? {};
    return Math.abs(value - levelOf(person)) <= give ? 1 : 0;
  });
  return { value: (person: number) => levels[person]?.value ?? 0, covered: mean(covered) };
}

console.log(HEADER);
for (const calls of [1, 2, 3, 5]) {
  const average = (person: number) =>
    mean((guesses[person] ?? []).slice(0, calls).map(({ value }) => value));
  console.log(`${row(`${calls}통, 그냥 평균`, average)} |`);
  const { value, covered } = followed(calls);
  console.log(`${row(`${calls}통, 우리 코드`, value)} ${percent(covered)} |`);
}
for (const [name, from, spread] of [
  ["본인 짐작", "guess", 0.8],
  ["시험 등급", "test", 0.4],
] as const) {
  const { value, covered } = followed(5, (person) => [
    { from, value: levelOf(person) + spread * normal(), at: new Date(START) },
  ]);
  console.log(`${row(`${name}을 알고 5통`, value)} ${percent(covered)} |`);
}

console.log("\n## 코드에 적을 값\n");
const { base, weights } = learn(everyone, FEATURES);
console.log({
  BASE: base.toFixed(3),
  WEIGHTS: Object.fromEntries(FEATURES.map((name, index) => [name, weights[index]?.toFixed(3)])),
});
