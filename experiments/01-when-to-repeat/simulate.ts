// 표현을 몇 개씩, 얼마나 띄워서 되풀이해야 오래 남는지 견줘요. 기억이 움직이는 방식을 세 가지로 달리 둬요.
// 실행: node experiments/01-when-to-repeat/simulate.ts [학습자 수]
import { fsrs, Rating } from "ts-fsrs";
import { catalogue, type Expression } from "../../src/learning/expressions.ts";
import { pick } from "../../src/learning/pick.ts";
import type { Progress, Stage } from "../../src/learning/progress.ts";
import { after, type What } from "../../src/learning/schedule.ts";

const DAY = 86_400_000;
const START = Date.parse("2026-01-01T12:00:00Z");
const LEARNERS = Number(process.argv[2] ?? 120);
const PRACTICE_DAYS = 56;
const REST_DAYS = 14;
/** 통화마다 마련해 두는 표현 수. 친구는 이 가운데 두세 개를 써요(실험 0005). */
const OFFERED = 8;

/** 정해 두고, 바꾸면 결과가 뒤집히는지 따로 보는 값이에요. */
interface Assumptions {
  /** 하루에 통화할 확률 */
  callChance: number;
  /** 마련해 둔 표현 하나가 그날 이야기에 맞아서 오갈 확률 */
  woven: number;
  /** 들은 표현을 알아차릴 확률 */
  noticed: number;
  /** 그 표현이 어울리는 자리에서 떠올랐을 때, 친구보다 먼저 그 표현으로 말할 확률 */
  chosen: number;
  /** 친구 말을 바로 따라 쓸 확률 */
  echoed: number;
  /** 듣기만 한 것이 말하기 기억을 키우는 정도. 스스로 떠올린 것이 1이에요. */
  hearingForSaying: number;
  /** 통화한 뒤 반나절쯤 지나 호스트가 채팅으로 물어보는 표현 수 */
  practised: number;
}

const USUAL: Assumptions = {
  callChance: 0.7,
  woven: 2.6 / OFFERED,
  noticed: 0.8,
  chosen: 0.5,
  echoed: 0.2,
  hearingForSaying: 0.5,
  practised: 0,
};

/** 한 표현의 기억 하나예요. */
interface Memory {
  chance(at: number): number;
  meet(at: number, weight: number): void;
}
type World = (random: () => number) => () => Memory;

// 외국어 단어 실험에 맞춘 값이에요. Pavlik & Anderson (2003), An ACT-R model of the spacing effect, 표 1.
const ACT = { a: 0.167, c: 0.232, s: 0.252, threshold: -0.669, between: 0.031 };

const worlds: Record<string, World> = {
  // 자주 만나면 금방 잊고, 띄엄띄엄 만나면 오래 가요.
  "ACT-R": (random) => {
    const learner = Math.exp(0.15 * normal(random));
    return () => {
      const item = 0.12 * normal(random);
      const meetings: { at: number; decay: number; weight: number }[] = [];
      const activation = (at: number) =>
        Math.log(
          meetings.reduce((sum, one) => {
            const seconds = Math.max(1, ((at - one.at) / 1000) * ACT.between);
            return sum + one.weight * seconds ** -one.decay;
          }, 0),
        );
      return {
        chance: (at) =>
          meetings.length === 0
            ? 0
            : 1 / (1 + Math.exp((ACT.threshold + item - activation(at)) / ACT.s)),
        meet(at, weight) {
          const before = meetings.length === 0 ? 0 : Math.exp(activation(at));
          meetings.push({ at, decay: (ACT.c * before + ACT.a) * learner, weight });
        },
      };
    };
  },
  // 만날 때마다 머리에 남을지가 갈리고, 한번 남으면 FSRS대로 잊어요. 늘 배우는 일은 아니라서 확률을 낮게 둬요.
  "남거나 말거나": (random) => {
    const model = fsrs({ enable_short_term: false });
    const caught = 0.12 * Math.exp(0.4 * normal(random));
    return () => {
      let state: { stability: number; difficulty: number; at: number } | undefined;
      return {
        chance: (at) =>
          state ? model.forgetting_curve((at - state.at) / DAY, state.stability) : 0,
        meet(at, weight) {
          if (!state && random() > caught * weight) return;
          const days = state ? (at - state.at) / DAY : 0;
          const grade = weight === 1 ? Rating.Good : Rating.Hard;
          state = { ...model.next_state(state ?? null, days, grade), at };
        },
      };
    };
  },
  // 언제 만나든 만날 때마다 반감기가 두 배까지 늘어요. 띄워도 이득이 없는 세계예요.
  "간격 효과 없음": (random) => {
    const learner = Math.exp(0.25 * normal(random));
    return () => {
      const item = Math.exp(0.3 * normal(random)) * learner;
      let halfLife = 0;
      let lastAt = 0;
      return {
        chance: (at) => (halfLife === 0 ? 0 : 2 ** (-(at - lastAt) / DAY / halfLife)),
        meet(at, weight) {
          halfLife = halfLife === 0 ? 0.35 * weight * item : halfLife * (1 + weight);
          lastAt = at;
        },
      };
    };
  },
};

interface Known {
  expression: Expression;
  hearing: Memory;
  saying: Memory;
  progress: Progress;
  metAt: number[];
}
type Policy = (known: Known[], at: number, random: () => number) => Expression[];

const suits = ({ expression }: Known) => expression.level <= 3;
const fresh = (known: Known[]) => known.filter((one) => one.metAt.length === 0 && suits(one));
const chosen = (some: Known[]) => some.map(({ expression }) => expression);
const ours =
  (rotation: number, gapDays: number): Policy =>
  (known, at, random) =>
    pick(
      known.map(({ progress }) => progress),
      { level: 2, most: OFFERED, rotation, gapDays, now: new Date(at), random },
    );

const simple: Record<string, Policy> = {
  "늘 새 표현": (known, _, random) => chosen(sample(fresh(known), OFFERED, random)),
  아무거나: (known, _, random) => chosen(sample(known.filter(suits), OFFERED, random)),
  "4통 내리 같은 표현": (known, _, random) => {
    const current = known.filter(({ metAt }) => metAt.length > 0 && metAt.length < 4);
    const more = sample(fresh(known), OFFERED - current.length, random);
    return chosen([...current, ...more].slice(0, OFFERED));
  },
  "1·2·4·8·16일 사다리": (known, at, random) => {
    const due = known.filter(({ metAt }) => {
      const last = metAt.at(-1);
      return last !== undefined && at - last >= (2 ** (metAt.length - 1) - 0.3) * DAY;
    });
    const some = sample(due, OFFERED - 1, random);
    return chosen([...some, ...sample(fresh(known), OFFERED - some.length, random)]);
  },
};

/** 통화를 마치고 두 주 뒤에 남은 표현 수 */
interface Result {
  say: number;
  hear: number;
  met: number;
}

function live(world: World, policy: Policy, assume: Assumptions, seed: number): Result {
  const random = seeded(seed);
  const remember = world(random);
  const known: Known[] = expressions.map((expression) => ({
    expression,
    hearing: remember(),
    saying: remember(),
    progress: {
      expression,
      stage: "new",
      schedule: null,
      lastMetAt: null,
      lastAskedAt: null,
      timesHeard: 0,
      timesUsed: 0,
    },
    metAt: [],
  }));
  const byId = new Map(known.map((one) => [one.expression.id, one]));
  for (let day = 0; day < PRACTICE_DAYS; day += 1) {
    if (random() > assume.callChance) continue;
    const at = START + day * DAY + (random() - 0.5) * 0.3 * DAY;
    const met: Known[] = [];
    for (const { id } of policy(known, at, random)) {
      const one = byId.get(id);
      if (!one || random() > assume.woven) continue;
      one.metAt.push(at);
      learn(one.progress, encounter(one, at, assume, random), new Date(at));
      met.push(one);
    }
    for (const one of met.slice(0, assume.practised)) practise(one, at + 0.5 * DAY, random);
  }
  const later = START + (PRACTICE_DAYS + REST_DAYS) * DAY;
  return {
    say: total(known, ({ saying }) => saying.chance(later)),
    hear: total(known, ({ hearing }) => hearing.chance(later)),
    met: known.filter(({ metAt }) => metAt.length > 0).length,
  };
}

/** 통화에서 표현 하나를 만나요. 일정을 짜는 쪽은 돌려준 것만 볼 수 있어요. */
function encounter(
  { hearing, saying }: Known,
  at: number,
  assume: Assumptions,
  random: () => number,
): What {
  if (random() < saying.chance(at) * assume.chosen) {
    saying.meet(at, 1);
    hearing.meet(at, 1);
    return "used";
  }
  if (random() > assume.noticed) return "heard";
  hearing.meet(at, 1);
  const isEchoed = random() < assume.echoed;
  saying.meet(at, isEchoed ? (1 + assume.hearingForSaying) / 2 : assume.hearingForSaying);
  return isEchoed ? "helped" : "heard";
}

/** "이럴 때 뭐라고 해요?"라고 묻고 답을 알려 줘요. 틀려도 답을 보니까 한 번 배운 셈이에요. */
function practise({ hearing, saying, progress }: Known, at: number, random: () => number): void {
  const what = random() < saying.chance(at) ? "recalled" : "forgot";
  saying.meet(at, 1);
  hearing.meet(at, 1);
  progress.schedule = after(what, progress.schedule, new Date(at));
}

function learn(progress: Progress, what: What, at: Date): void {
  progress.schedule = after(what, progress.schedule, at);
  progress.lastMetAt = at;
  if (what === "used") progress.timesUsed += 1;
  else progress.timesHeard += 1;
  const stages: Stage[] = ["new", "heard", "helped", "used"];
  const reached = what === "used" ? "used" : what === "helped" ? "helped" : "heard";
  if (stages.indexOf(reached) > stages.indexOf(progress.stage)) progress.stage = reached;
}

const expressions: Expression[] = (await catalogue()).map((one, index) => ({
  id: String(index),
  groupId: null,
  personId: null,
  pattern: null,
  useWhen: "",
  kind: "",
  level: 2,
  tests: [],
  example: "",
  isRetired: false,
  ...one,
}));

function run(policies: Record<string, Policy>, assume = USUAL): void {
  const names = Object.keys(worlds);
  console.log(
    `| 방법 | 만난 표현 | ${names.map((name) => `${name}: 말하기 | 듣기`).join(" | ")} |`,
  );
  console.log(`| --- | --- |${" --- | --- |".repeat(names.length)}`);
  for (const [name, policy] of Object.entries(policies)) {
    const cells: string[] = [];
    let met = "";
    for (const world of Object.values(worlds)) {
      const results = Array.from({ length: LEARNERS }, (_, i) =>
        live(world, policy, assume, i + 1),
      );
      met = mean(results.map((result) => result.met)).toFixed(0);
      for (const field of ["say", "hear"] as const) {
        const values = results.map((result) => result[field]);
        const error = (1.96 * spread(values)) / Math.sqrt(LEARNERS);
        cells.push(`${mean(values).toFixed(1)} ±${error.toFixed(1)}`);
      }
    }
    console.log(`| ${name} | ${met} | ${cells.join(" | ")} |`);
  }
}

console.log("한 번 들은 표현을 하루 뒤에 알아들을 확률");
for (const [name, world] of Object.entries(worlds)) {
  const random = seeded(7);
  const chances = Array.from({ length: 3000 }, () => {
    const memory = world(random)();
    memory.meet(START, 1);
    return memory.chance(START + DAY);
  });
  console.log(`- ${name}: ${(100 * mean(chances)).toFixed(0)}%`);
}

console.log(
  `\n${PRACTICE_DAYS}일 통화하고 ${REST_DAYS}일 뒤에 남은 표현 수. 학습자 ${LEARNERS}명 평균과 95% 구간`,
);
run({
  ...simple,
  "3개씩 돌리기": ours(3, 0.5),
  "6개씩 돌리기": ours(6, 1.5),
  "9개씩 돌리기": ours(9, 1.5),
  "12개씩 돌리기": ours(12, 1.5),
  "18개씩 돌리기": ours(18, 1.5),
  "30개씩 돌리기": ours(30, 1.5),
});
console.log("\n9개씩 돌릴 때 비워 두는 날수");
run({ 하루: ours(9, 0.5), 이틀: ours(9, 1.5), 나흘: ours(9, 3.5), 일주일: ours(9, 6.5) });
console.log("\n통화 한 번에 오가는 표현 수");
for (const count of [1, 2.6, 4, 6]) {
  run({ [`${count}개`]: ours(9, 1.5) }, { ...USUAL, woven: count / OFFERED });
}

const main: Record<string, Policy> = {
  ...pickSome(["늘 새 표현", "1·2·4·8·16일 사다리"]),
  "9개씩 돌리기": ours(9, 1.5),
};
const variations: [string, Partial<Assumptions>][] = [
  ["통화한 뒤 반나절쯤 지나 호스트가 표현 3개를 채팅으로 물어볼 때", { practised: 3 }],
  ["듣기만 해도 말하기가 많이 늘 때", { hearingForSaying: 0.9 }],
  ["듣기만 해서는 말하기가 거의 안 늘 때", { hearingForSaying: 0.2 }],
  ["일주일에 두세 번만 통화할 때", { callChance: 0.35 }],
  ["알아차리기 어려울 때", { noticed: 0.5 }],
  ["떠올라도 잘 쓰지 않을 때", { chosen: 0.2 }],
];
for (const [name, change] of variations) {
  console.log(`\n${name}`);
  run(main, { ...USUAL, ...change });
}

function pickSome(names: string[]): Record<string, Policy> {
  return Object.fromEntries(Object.entries(simple).filter(([name]) => names.includes(name)));
}

function total(known: Known[], value: (one: Known) => number): number {
  return known.reduce((sum, one) => sum + value(one), 0);
}

function sample<Item>(from: Item[], count: number, random: () => number): Item[] {
  const left = [...from];
  const some: Item[] = [];
  while (left.length > 0 && some.length < count) {
    some.push(...left.splice(Math.floor(random() * left.length), 1));
  }
  return some;
}

function mean(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function spread(values: number[]): number {
  const center = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - center) ** 2)));
}

function normal(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

/** 같은 씨앗이면 늘 같은 수가 나와요. mulberry32예요. */
function seeded(seed: number): () => number {
  let state = Math.imul(seed, 2_654_435_761) | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
