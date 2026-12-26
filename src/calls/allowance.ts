import { type Database, only } from "../database/database.ts";
import type { Group } from "../group/groups.ts";
import { localTime } from "../group/local-time.ts";
import { isResting, type Person } from "../group/people.ts";
import { Refusal } from "../refusal.ts";

interface Usage {
  rangThatDay: number;
  plannedThatDay: number;
  minutesThisMonth: number;
}

/**
 * 지금 이 사람에게 전화를 걸어도 되는지 봐요. 안 되면 이유를 돌려줘요. 걸려 온 전화를 받는 데는
 * 제한이 없어요.
 */
export async function whyNotCall(
  db: Database,
  group: Group,
  person: Person,
  now = new Date(),
): Promise<Refusal | undefined> {
  const usage = await usageOf(db, group, person, { at: now, now });
  const refusal = whyNotThen(group, person, now, usage);
  if (refusal) return refusal;
  if (usage.rangThatDay < group.callsPerDay) return undefined;
  return new Refusal(
    `${person.name}에게 오늘 이미 ${usage.rangThatDay}번 걸었어요. 하루에 ${group.callsPerDay}번까지예요.`,
    "내일로 예약해 주세요. 본인이 거는 전화는 언제든 받아요.",
  );
}

/** 그때 전화하기로 해도 되는지 봐요. 이미 예약한 전화의 때를 바꾸는 중이면 그 전화는 빼고 세요. */
export async function whyNotPlan(
  db: Database,
  group: Group,
  person: Person,
  at: Date,
  { now = new Date(), moving }: { now?: Date; moving?: string } = {},
): Promise<Refusal | undefined> {
  if (at <= now) {
    return new Refusal("이미 지난 때로는 예약할 수 없어요.", "앞으로 올 때를 적어 주세요.");
  }
  const usage = await usageOf(db, group, person, { at, now, moving });
  const refusal = whyNotThen(group, person, at, usage);
  if (refusal) return refusal;
  const calls = usage.rangThatDay + usage.plannedThatDay;
  if (calls < group.callsPerDay) return undefined;
  return new Refusal(
    `그날 ${person.name}에게 걸었거나 걸기로 한 전화가 벌써 ${calls}번이에요. 하루에 ${group.callsPerDay}번까지예요.`,
    "다른 날로 예약하거나, 그날 예약한 전화를 바꿔 주세요.",
  );
}

/** 쉬는 날이거나 전화하는 시간이 아니라서, 얼마나 통화했는지와 상관없이 그때는 걸 수 없는 이유예요. */
export function whyNotAt(group: Group, person: Person, at: Date): Refusal | undefined {
  const [date = "", time = ""] = localTime(at, group.timezone).split(" ");
  if (isResting(person, date)) {
    const until = person.noCalls?.until;
    return new Refusal(
      `${person.name}에게는 ${until ? `${until}까지` : "따로 말할 때까지"} 전화를 쉬기로 했어요.`,
      "그 뒤로 예약하거나, 다시 걸어도 된다고 하면 change_person의 no_calls를 풀어 주세요.",
    );
  }
  if (time < group.callsFrom || time >= group.callsUntil) {
    return new Refusal(
      `${time}에는 걸 수 없어요. 전화는 ${group.callsFrom}부터 ${group.callsUntil}까지만 걸어요.`,
      "그 시간 안으로 예약해 주세요.",
    );
  }
  return undefined;
}

/** 그날 몇 번 걸었는지와 상관없이 그때는 걸 수 없는 이유예요. */
function whyNotThen(group: Group, person: Person, at: Date, usage: Usage): Refusal | undefined {
  const refusal = whyNotAt(group, person, at);
  if (refusal) return refusal;
  if (usage.minutesThisMonth >= group.monthlyMinutes) {
    return new Refusal(
      `그 달에 건 통화가 ${Math.round(usage.minutesThisMonth)}분이라 한도 ${group.monthlyMinutes}분을 다 썼어요.`,
      "더 걸어도 되는지 사용자에게 묻고 한도를 바꿔 주세요. 본인이 거는 전화는 받아요.",
    );
  }
  return undefined;
}

/** 이번 달에 그룹 전체가 건 통화 시간이에요. */
export async function minutesUsed(db: Database, group: Group, now = new Date()): Promise<number> {
  return (await usageOf(db, group, null, { at: now, now })).minutesThisMonth;
}

async function usageOf(
  db: Database,
  group: Group,
  person: Person | null,
  { at, now, moving }: { at: Date; now: Date; moving?: string },
): Promise<Usage> {
  return only(
    await db.query<Usage>(
      `with ours as (
         select calls.*, rang_at at time zone $2 as rang_locally,
           planned_for at time zone $2 as planned_locally
         from calls join people on people.id = person_id
         where people.group_id = $1 and direction = 'to person'
           and coalesce(rang_at, planned_for) > $3::timestamptz - interval '32 days'
       ), local as (select $3::timestamptz at time zone $2 as time)
       select
         (count(*) filter (where person_id = $4 and rang_locally::date = local.time::date
           and status <> 'failed' and (status <> 'cancelled' or provider_call_id is not null)))::int
           as "rangThatDay",
         (count(*) filter (where person_id = $4 and status = 'planned'
           and planned_locally::date = local.time::date and ours.id is distinct from $5))::int
           as "plannedThatDay",
         coalesce(sum(extract(epoch from coalesce(ended_at, $6) - picked_up_at)) filter (
           where date_trunc('month', rang_locally) = date_trunc('month', local.time)
         ), 0)::float8 / 60 as "minutesThisMonth"
       from local left join ours on true`,
      [group.id, group.timezone, at, person?.id ?? null, moving ?? null, now],
    ),
  );
}
