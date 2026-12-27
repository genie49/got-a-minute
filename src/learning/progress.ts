import type { Database } from "../database/database.ts";
import type { Person } from "../group/people.ts";
import { type Expression, expressionsFor } from "./expressions.ts";
import { after, type Schedule, type What } from "./schedule.ts";

/** 한 표현에 익숙해지는 단계예요. 듣고, 따라 쓰고, 스스로 쓰다가, 여러 날 써서 몸에 배요. */
export type Stage = "new" | "heard" | "helped" | "used" | "settled";

export interface Progress {
  expression: Expression;
  stage: Stage;
  /** 스스로 쓴 적이 있으면 언제 다시 만날지예요. */
  schedule: Schedule | null;
  lastMetAt: Date | null;
  /** 호스트가 마지막으로 물어본 때 */
  lastAskedAt: Date | null;
  timesHeard: number;
  timesUsed: number;
  /** 통화에서 막혔거나 못 알아들은 적이 있어요. */
  wasStuck: boolean;
}

/** 호스트가 넣어 달라고 한 말이에요. 통화에서 막혀 저절로 생긴 말과, 그룹이 없는 기본 목록은 아니에요. */
export function isAsked({ expression, wasStuck }: Progress): boolean {
  return expression.groupId !== null && !wasStuck;
}

export interface Evidence {
  personId: string;
  expressionId: string;
  what: What;
  callId?: string;
  /** 그 말을 한 부분이에요. 호스트가 피드백할 때 그대로 보여 줄 수 있어요. */
  quote?: string;
}

/** 스스로 쓴 날이 이만큼 되면 몸에 뱄다고 봐요. */
const SETTLED_DAYS = 3;

const SCHEDULE_COLUMNS = `stability, difficulty, reps, lapses, last_at as "lastAt", due`;

/** 표현을 두고 일어난 일을 남기고, 다음에 만날 때를 다시 정해요. */
export async function record(
  db: Database,
  { personId, expressionId, what, callId, quote }: Evidence,
  at = new Date(),
): Promise<void> {
  await db.transaction(async (db) => {
    const [before = null] = await db.query<Schedule>(
      `select ${SCHEDULE_COLUMNS} from schedule where person_id = $1 and expression_id = $2
       for update`,
      [personId, expressionId],
    );
    await db.query(
      `insert into evidence (person_id, expression_id, call_id, what, quote, at)
       values ($1, $2, $3, $4, $5, $6)`,
      [personId, expressionId, callId ?? null, what, quote ?? "", at],
    );
    const next = after(what, before, at);
    if (!next || next === before) return;
    await db.query(
      `insert into schedule
         (person_id, expression_id, stability, difficulty, reps, lapses, last_at, due)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       on conflict (person_id, expression_id) do update set stability = excluded.stability,
         difficulty = excluded.difficulty, reps = excluded.reps, lapses = excluded.lapses,
         last_at = excluded.last_at, due = excluded.due`,
      [
        personId,
        expressionId,
        next.stability,
        next.difficulty,
        next.reps,
        next.lapses,
        next.lastAt,
        next.due,
      ],
    );
  });
}

/** 이 사람이 배울 수 있는 모든 표현과, 각각 얼마나 익숙한지예요. */
export async function progressOf(
  db: Database,
  person: Pick<Person, "id" | "groupId">,
): Promise<Progress[]> {
  const expressions = await expressionsFor(db, person);
  const schedules = await db.query<Schedule & { id: string }>(
    `select expression_id as id, ${SCHEDULE_COLUMNS} from schedule where person_id = $1`,
    [person.id],
  );
  const seen = await db.query<Omit<Progress, "expression" | "schedule"> & { id: string }>(
    `select expression_id as id,
       count(*) filter (where what in ('heard', 'missed', 'helped'))::int as "timesHeard",
       count(*) filter (where what = 'used')::int as "timesUsed", max(at) as "lastMetAt",
       max(at) filter (where what in ('recalled', 'forgot', 'knew')) as "lastAskedAt",
       bool_or(what in ('stuck', 'missed')) as "wasStuck",
       case
         when bool_or(what = 'knew') then 'settled'
         when count(distinct (at at time zone groups.timezone)::date)
           filter (where what in ('used', 'recalled')) >= $2
           then 'settled'
         when bool_or(what in ('used', 'recalled')) then 'used'
         when bool_or(what in ('helped', 'misused')) then 'helped'
         else 'heard' end as stage
     from evidence join groups on groups.id = $3
     where person_id = $1 group by expression_id`,
    [person.id, SETTLED_DAYS, person.groupId],
  );
  const scheduleOf = new Map(schedules.map(({ id, ...schedule }) => [id, schedule]));
  const seenOf = new Map(seen.map(({ id, ...rest }) => [id, rest]));
  return expressions.map((expression) => ({
    expression,
    schedule: scheduleOf.get(expression.id) ?? null,
    ...(seenOf.get(expression.id) ?? {
      stage: "new",
      timesHeard: 0,
      timesUsed: 0,
      lastMetAt: null,
      lastAskedAt: null,
      wasStuck: false,
    }),
  }));
}
