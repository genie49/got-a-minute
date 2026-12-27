import { localDate } from "../group/local-time.ts";
import { isAsked, type Progress } from "./progress.ts";

const MOST = 3;
/** 통화에서 만난 지 이만큼 지나면 이미 많이 잊어서, 다시 통화에서 만나는 편이 나아요. */
const FRESH_MS = 3 * 86_400_000;

/**
 * 호스트가 글로 떠올려 보게 할 표현이에요. 요즘 통화에서 만났는데 아직 스스로 못 쓰는 것부터 고르고, 자리가
 * 남으면 잊을 때가 된 것을 골라요. 근거는 docs/experiments/0001-when-to-repeat.md에 있어요.
 */
export function toAsk(progress: Progress[], timezone: string, now = new Date()): Progress[] {
  // 호스트에게는 다시 물을 날만 알려 줘서, 그날이면 몇 시든 물을 수 있어야 해요.
  const today = localDate(now, timezone);
  const isDue = ({ schedule }: Progress) =>
    schedule !== null && localDate(schedule.due, timezone) <= today;
  const isFresh = ({ stage, lastMetAt, lastAskedAt }: Progress) =>
    (stage === "heard" || stage === "helped") &&
    lastMetAt !== null &&
    now.getTime() - lastMetAt.getTime() < FRESH_MS &&
    (lastAskedAt === null || lastAskedAt < lastMetAt);
  const fresh = progress
    .filter(isFresh)
    // 하고 싶었는데 막힌 말이 먼저예요.
    .toSorted((a, b) => Number(isOwn(b)) - Number(isOwn(a)) || met(b) - met(a));
  const due = progress
    .filter((one) => isDue(one) && !fresh.includes(one))
    .toSorted((a, b) => (a.schedule?.due.getTime() ?? 0) - (b.schedule?.due.getTime() ?? 0));
  return [...fresh, ...due].slice(0, MOST);
}

/**
 * 호스트가 넣었는데 아직 스스로 말하지 못한 표현이에요. 아직 안 물은 것부터, 물은 지 오래된 순서예요. 통화에서는
 * 몇 개밖에 못 만나서, 때를 정해 두고 다 익히려면 앞에서부터 날마다 몇 개씩 글로 물어야 해요.
 */
export function notYetSaid(progress: Progress[]): Progress[] {
  return progress
    .filter((one) => isAsked(one) && !one.schedule)
    .toSorted((a, b) => (a.lastAskedAt?.getTime() ?? 0) - (b.lastAskedAt?.getTime() ?? 0));
}

const isOwn = ({ expression }: Progress) => expression.personId !== null;
const met = ({ lastMetAt }: Progress) => lastMetAt?.getTime() ?? 0;
