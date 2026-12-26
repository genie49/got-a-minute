import { createEmptyCard, fsrs, type Grade, Rating, State } from "ts-fsrs";

/** 통화나 연습에서 한 표현을 두고 일어난 일이에요. 통화 한 번에 표현마다 하나씩 남겨요. */
export type What =
  /** 친구가 말했고, 알아들은 것 같아요. */
  | "heard"
  /** 친구가 말했는데 알아듣지 못했어요. */
  | "missed"
  /** 하고 싶은 말인데 영어로 나오지 않았어요. */
  | "stuck"
  /** 친구가 방금 한 말을 따라 썼어요. */
  | "helped"
  /** 스스로 떠올려 썼어요. */
  | "used"
  /** 쓰긴 했는데 뜻이나 모양이 틀렸어요. */
  | "misused"
  /** 호스트와 연습할 때 떠올렸거나 떠올리지 못했어요. */
  | "recalled"
  | "forgot"
  /** 원래 알던 표현이에요. */
  | "knew";

/** 스스로 써 본 표현을 다음에 언제 다시 만나면 좋을지예요. */
export interface Schedule {
  /** 떠올릴 확률이 90%로 떨어질 때까지 걸리는 날수 */
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  lastAt: Date;
  due: Date;
}

// FSRS는 스스로 떠올린 기억을 다루는 모형이에요. 지나가다 들은 표현에 쓰면 실제보다 훨씬 오래 기억한다고
// 봐서, 처음 스스로 쓴 때부터 셈해요. 근거는 docs/experiments/0001-when-to-repeat.md에 있어요.
const STARTS = new Set<What>(["used", "recalled", "knew"]);

const GRADES: Partial<Record<What, Grade>> = {
  missed: Rating.Again,
  stuck: Rating.Again,
  misused: Rating.Again,
  forgot: Rating.Again,
  helped: Rating.Hard,
  used: Rating.Good,
  recalled: Rating.Good,
  knew: Rating.Easy,
};

/** 떠올릴 확률이 이만큼 떨어지면 다시 만나게 해요. FSRS가 권하는 값이고 토익 학습 도구도 이 값을 써요. */
const RETENTION = 0.9;

// 통화는 하루에 한두 번이라 몇 분 뒤에 다시 묻는 단계는 쓰지 않아요.
const scheduler = fsrs({ request_retention: RETENTION, enable_short_term: false });

/** 이 일이 있은 뒤의 일정이에요. 아직 스스로 쓴 적이 없으면 일정도 없어요. */
export function after(what: What, before: Schedule | null, at: Date): Schedule | null {
  const grade = GRADES[what];
  if (!grade || (!before && !STARTS.has(what))) return before;
  // 늦게 되짚은 통화예요. 그 뒤에 있던 일까지 벌써 셈했어요.
  if (before && at < before.lastAt) return before;
  const card = before
    ? {
        ...createEmptyCard(before.lastAt),
        ...before,
        last_review: before.lastAt,
        state: State.Review,
      }
    : createEmptyCard(at);
  const { reps, lapses, ...next } = scheduler.next(card, at, grade).card;
  // 방금 쓴 표현은 하루도 안 지나서 일정이 거의 늘지 않아요. 원래 알던 말이면 처음 만난 셈 칠 때보다 이르게
  // 묻지 않아요.
  const fresh = scheduler.next(createEmptyCard(at), at, grade).card;
  const { stability, difficulty, due } =
    what === "knew" && fresh.stability > next.stability ? fresh : next;
  return { stability, difficulty, reps, lapses, due, lastAt: at };
}

/** 지금 떠올릴 수 있을 확률이에요. */
export function chanceToRecall(schedule: Pick<Schedule, "stability" | "lastAt">, now: Date) {
  const days = Math.max(0, now.getTime() - schedule.lastAt.getTime()) / 86_400_000;
  return scheduler.forgetting_curve(days, schedule.stability);
}
