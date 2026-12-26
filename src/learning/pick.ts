import type { Expression } from "./expressions.ts";
import type { Progress } from "./progress.ts";
import { chanceToRecall } from "./schedule.ts";

export interface PickOptions {
  /** 이 사람의 말하기 수준이에요. 표현의 level과 같은 눈금이에요. */
  level: number;
  /** 통화 한 번에 마련해 둘 표현 수. 친구는 이 가운데 이야기에 맞는 두세 개만 써요. */
  most?: number;
  /** 아직 스스로 못 쓰는 표현을 한꺼번에 이만큼까지만 되풀이해요. */
  rotation?: number;
  /** 같은 표현을 다시 꺼내기 전에 비워 둘 날수 */
  gapDays?: number;
  now?: Date;
  random?: () => number;
}

const MOST = 8;
/** 써 본 표현이 많이 쌓여도 새 표현이 들어올 자리를 남겨요. */
const MOST_DUE = 3;
const ROTATION = 9;
const GAP_DAYS = 1.5;
/** 막혔던 말은 통화마다 몇 개씩 생겨서, 다 되풀이하면 새 표현이 들어올 자리가 없어요. */
const MOST_OWN = 4;
/** 이만큼 들려줬는데도 쓰지 않으면 자리를 다른 표현에 내줘요. */
const HEARD_PLENTY = 10;
/** 지금 수준보다 이만큼 어렵거나 쉬운 표현까지 새로 들여요. */
const REACH = 1.25;
const DAY = 86_400_000;

/**
 * 스스로 써 본 표현은 잊을 때쯤 다시 만나게 하고, 아직 못 쓰는 표현은 몇 개만 두고 되풀이해요.
 * 새 표현은 되풀이하는 자리가 비었을 때만 들여요.
 */
export function pick(
  progress: Progress[],
  {
    level,
    most = MOST,
    rotation = ROTATION,
    gapDays = GAP_DAYS,
    now = new Date(),
    random = Math.random,
  }: PickOptions,
): Expression[] {
  const daysSince = (at: Date) => (now.getTime() - at.getTime()) / DAY;
  const isRested = ({ lastMetAt }: Progress) => !lastMetAt || daysSince(lastMetAt) >= gapDays;
  const due = progress.filter((one) => one.schedule && one.schedule.due <= now && isRested(one));
  const learning = withFewOwn(
    progress.filter((one) => !one.schedule && one.stage !== "new" && one.timesHeard < HEARD_PLENTY),
  );
  const fresh = progress.filter(
    ({ stage, expression }) =>
      stage === "new" &&
      (isAsked(expression) || !(isTooEasy(expression, level) || isTooHard(expression, level))),
  );

  const picked: Progress[] = [];
  const draw = (from: Progress[], weigh: (one: Progress) => number, count: number) => {
    const left = from.filter((one) => !picked.includes(one));
    for (let drawn = 0; drawn < count && left.length > 0 && picked.length < most; drawn += 1) {
      const weights = left.map((one) => weigh(one) * (picked.some(isLike(one)) ? 0.4 : 1));
      picked.push(...left.splice(choose(weights, random), 1));
    }
  };
  const urgency = ({ schedule }: Progress) =>
    schedule ? 1 - chanceToRecall(schedule, now) + daysSince(schedule.due) / schedule.stability : 0;
  draw(due, urgency, MOST_DUE);
  draw(
    learning.filter(isRested),
    (one) => (one.lastMetAt ? daysSince(one.lastMetAt) : 1) * worth(one.expression),
    most - (learning.length < rotation ? 1 : 0) - picked.length,
  );
  draw(
    fresh,
    ({ expression }) => appeal(expression, level),
    Math.max(0, rotation - learning.length),
  );
  draw([...due, ...learning.filter(isRested)], () => 1, most);

  return picked.map(({ expression }) => expression);
}

export function isTooEasy(expression: Pick<Expression, "level">, level: number): boolean {
  return expression.level < level - REACH;
}

export function isTooHard(expression: Pick<Expression, "level">, level: number): boolean {
  return expression.level > level + REACH;
}

/** 막혔던 말은 요즘 것만 남겨요. */
function withFewOwn(learning: Progress[]): Progress[] {
  const own = learning
    .filter(({ expression }) => expression.personId !== null)
    .toSorted((a, b) => (b.lastMetAt?.getTime() ?? 0) - (a.lastMetAt?.getTime() ?? 0));
  const old = new Set(own.slice(MOST_OWN));
  return learning.filter((one) => !old.has(one));
}

/** 막혔던 말은 본인이 하고 싶었던 말이라 더 쳐줘요. */
function worth({ personId }: Expression): number {
  return personId ? 1.5 : 1;
}

/** 본인이 막혔거나 호스트가 넣어 달라고 한 말이에요. 기본 목록에는 그룹이 없어요. */
function isAsked({ groupId }: Expression): boolean {
  return groupId !== null;
}

/** 새 표현은 지금 수준보다 조금 어려운 것이 좋아요. */
function appeal(expression: Expression, level: number): number {
  if (isAsked(expression)) return 4;
  return Math.exp(-Math.abs(expression.level - (level + 0.25)));
}

function isLike(one: Progress) {
  return (other: Progress) => one.expression.kind === other.expression.kind;
}

function choose(weights: number[], random: () => number): number {
  let left = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    left -= weight;
    if (left <= 0) return index;
  }
  return weights.length - 1;
}
