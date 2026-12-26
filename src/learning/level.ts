import type { Speech } from "./speech.ts";

/**
 * 말하기 수준이에요. OPIc으로 치면 1은 NH, 2는 IL, 3은 IM, 4는 IH, 5는 AL쯤이고 사이 값도 있어요.
 * 표현의 level도 같은 눈금이에요.
 */
export interface Level {
  value: number;
  /** 진짜 수준이 대략 열에 일곱 번은 value에서 이만큼 안에 있어요. */
  give: number;
}

/** 수준을 짐작하게 해 주는 것 하나예요. */
export interface Clue {
  /** 통화에서 한 말, 시험 등급, 본인이나 호스트의 짐작 */
  from: "call" | "test" | "guess";
  value: number;
  /** 통화면 영어로 한 낱말 수예요. 많을수록 더 믿어요. */
  words?: number;
  at: Date;
}

/** 이보다 적게 말한 통화로는 수준을 짐작하지 않아요. */
export const ENOUGH_WORDS = 100;
/** 아직 아무것도 모를 때의 짐작이에요. */
export const UNKNOWN_LEVEL: Level = { value: 2.25, give: 1.25 };

// 아래 숫자는 등급을 아는 1,281명의 인터뷰에 맞춘 값이에요. docs/experiments/0002-speaking-level.md
const BASE = -5.72;
const WEIGHTS: Record<Exclude<keyof Speech, "words">, number> = {
  turn: 1.545,
  variety: 5.089,
  joining: 0.073,
  past: 0.087,
  softening: 0.453,
};
/** 통화 한 번으로 짐작한 값의 분산이에요. 많이 말할수록 덜 흔들려요. */
const callNoise = (words: number) => 0.25 + 50 / words;
/** 말버릇 때문에 수준보다 늘 높거나 낮게 재어지는 정도. 통화가 쌓여도 줄지 않아요. */
const HABIT = 0.7;

const TEST_GIVE = 0.4;
const GUESS_GIVE = 0.8;
/** 한 달에 이만큼은 늘거나 줄 수 있어요. */
const MONTHLY_DRIFT = 0.15;
const MONTH = 30 * 86_400_000;

/** 말한 것을 센 값으로 짐작한 수준이에요. */
export function levelOf(speech: Speech): number {
  const { turn, variety, joining, past, softening } = WEIGHTS;
  return (
    BASE +
    turn * speech.turn +
    variety * speech.variety +
    joining * speech.joining +
    past * speech.past +
    softening * speech.softening
  );
}

/**
 * 실마리를 하나씩 받아들이며 고친 수준이에요. 통화 점수를 그냥 평균 내지 않고, 많이 말한 통화를 더
 * 믿으면서 그 사람의 말버릇이 만드는 치우침을 수준과 따로 셈해요. 시험 등급이 들어오면 치우침이 얼마인지
 * 드러나서, 그 뒤로는 통화만으로도 더 정확해져요.
 */
export function follow(clues: Clue[]): Level[] {
  let level = UNKNOWN_LEVEL.value;
  let habit = 0;
  // 수준의 분산, 말버릇의 분산, 둘이 함께 움직이는 정도
  let [ofLevel, ofHabit, together] = [UNKNOWN_LEVEL.give ** 2, HABIT ** 2, 0];
  let last: Date | undefined;
  return clues.map((clue) => {
    const months = last ? Math.max(0, clue.at.getTime() - last.getTime()) / MONTH : 0;
    ofLevel += MONTHLY_DRIFT ** 2 * months;
    last = clue.at;
    const showsHabit = clue.from === "call" ? 1 : 0;
    const noise = {
      call: callNoise(clue.words ?? ENOUGH_WORDS),
      test: TEST_GIVE ** 2,
      guess: GUESS_GIVE ** 2,
    }[clue.from];
    const [seenLevel, seenHabit] = [
      ofLevel + showsHabit * together,
      together + showsHabit * ofHabit,
    ];
    const total = seenLevel + showsHabit * seenHabit + noise;
    const surprise = clue.value - level - showsHabit * habit;
    level += (seenLevel / total) * surprise;
    habit += (seenHabit / total) * surprise;
    ofLevel -= seenLevel ** 2 / total;
    ofHabit -= seenHabit ** 2 / total;
    together -= (seenLevel * seenHabit) / total;
    return { value: level, give: Math.sqrt(ofLevel) };
  });
}

/** 등급 이름과, 그 이름이 눈금에서 차지하는 자리예요. IM1~3처럼 더 잘게는 믿을 만하게 재지 못해요. */
const GRADES = [
  ["NL", 0],
  ["NM", 0.5],
  ["NH", 1],
  ["IL", 2],
  ["IM", 3],
  ["IH", 4],
  ["AL", 5],
] as const;
export const GRADE_NAMES = GRADES.map(([name]) => name);
export type Grade = (typeof GRADES)[number][0];

export function gradeOf(value: number): Grade {
  const [first, ...rest] = GRADES;
  return rest.reduce(
    (nearest, grade) =>
      Math.abs(grade[1] - value) <= Math.abs(nearest[1] - value) ? grade : nearest,
    first as (typeof GRADES)[number],
  )[0];
}

export function gradeValue(grade: Grade): number {
  return GRADES.find(([name]) => name === grade)?.[1] ?? UNKNOWN_LEVEL.value;
}
