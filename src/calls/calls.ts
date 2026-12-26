import type { Said } from "../conversation/turn.ts";
import { type Database, isDuplicate, only, update } from "../database/database.ts";
import { Refusal } from "../refusal.ts";
import type { Review } from "../review/review.ts";

export type Direction = "to person" | "to friend";
export type Status =
  | "planned"
  | "ringing"
  | "talking"
  | "finished"
  | "missed"
  | "cancelled"
  | "failed";

export interface Call {
  id: string;
  friendId: string;
  personId: string;
  direction: Direction;
  status: Status;
  plannedFor: Date | null;
  reason: string;
  rangAt: Date | null;
  pickedUpAt: Date | null;
  endedAt: Date | null;
  endedBecause: string | null;
  briefing: string | null;
  transcript: Said[] | null;
  /** 통화가 끝난 뒤 되짚어 본 것. 아직 되짚지 않았으면 없어요. */
  review: Review | null;
  /** 호스트가 사용자에게 해 준 피드백. 아직 하지 않았으면 없어요. */
  feedback: string | null;
  /** 전화 사업자가 붙인 이름. 문제가 생기면 이걸로 물어봐요. */
  providerCallId: string | null;
}

export type NewCall = Pick<Call, "friendId" | "personId" | "direction" | "status"> &
  Partial<Pick<Call, "plannedFor" | "reason">>;

const SHORTEST_TALK_MS = 30_000;

const COLUMNS = `calls.id, friend_id as "friendId", person_id as "personId", direction, status,
  planned_for as "plannedFor", reason, rang_at as "rangAt", picked_up_at as "pickedUpAt",
  ended_at as "endedAt", ended_because as "endedBecause", briefing, transcript, review,
  feedback, provider_call_id as "providerCallId"`;

/** 울리는 전화를 넣을 때 둘 중 한 명이 통화 중이면 Refusal을 던져요. */
export async function addCall(db: Database, call: NewCall, now = new Date()): Promise<Call> {
  const adding = db.query<Call>(
    `insert into calls (friend_id, person_id, direction, status, planned_for, reason, rang_at)
     values ($1, $2, $3, $4, $5, $6, $7) returning ${COLUMNS}`,
    [
      call.friendId,
      call.personId,
      call.direction,
      call.status,
      call.plannedFor ?? null,
      call.reason ?? "",
      call.status === "ringing" ? now : null,
    ],
  );
  return only(await adding.catch(refuseIfBusy));
}

/** 한 사람이 동시에 두 통을 하지 못하게 데이터베이스가 막아요. */
function refuseIfBusy(error: unknown): never {
  if (!isDuplicate(error)) throw error;
  throw new Refusal(
    "둘 중 한 명이 지금 통화 중이에요.",
    "통화가 끝난 뒤에 다시 걸거나 예약해 주세요.",
  );
}

export async function callWithId(db: Database, id: string): Promise<Call> {
  return only(await db.query<Call>(`select ${COLUMNS} from calls where id = $1`, [id]));
}

/** 다른 그룹의 통화면 없는 것과 같아요. */
export async function callIn(db: Database, groupId: string, id: string): Promise<Call | undefined> {
  const [call] = await db.query<Call>(
    `select ${COLUMNS} from calls join people on people.id = person_id
     where calls.id = $1 and people.group_id = $2`,
    [id, groupId],
  );
  return call;
}

export interface CallFilter {
  personId?: string;
  friendId?: string;
  statuses?: Status[];
  most?: number;
}

/** 최근 통화부터예요. 아직 걸지 않은 통화는 걸기로 한 때로 줄을 세워요. */
export async function callsIn(
  db: Database,
  groupId: string,
  { personId, friendId, statuses, most = 20 }: CallFilter = {},
): Promise<Call[]> {
  return db.query<Call>(
    `select ${COLUMNS} from calls join people on people.id = person_id
     where people.group_id = $1
       and ($2::uuid is null or person_id = $2) and ($3::uuid is null or friend_id = $3)
       and ($4::text[] is null or status = any($4))
     order by coalesce(rang_at, planned_for) desc limit $5`,
    [groupId, personId ?? null, friendId ?? null, statuses ?? null, most],
  );
}

export interface History {
  lastTalkedAt: Date | null;
  timesTalked: number;
  /** 그 뒤로 친구가 마지막으로 걸었는데, 받지 않았거나 받자마자 끊은 전화 */
  missed: { at: Date; reason: string; wasPickedUp: boolean } | null;
}

export async function historyOf(
  db: Database,
  { id, friendId, personId }: Pick<Call, "id" | "friendId" | "personId">,
): Promise<History> {
  const calls = await db.query<Rung>(
    `select status, direction, reason, rang_at as "rangAt", picked_up_at as "pickedUpAt",
       ended_at as "endedAt" from calls
     where friend_id = $1 and person_id = $2 and id <> $3 and status in ('finished', 'missed')
     order by rang_at desc`,
    [friendId, personId, id],
  );
  const talks = calls.filter(hasTalked);
  const [last] = talks;
  const missed = (last ? calls.slice(0, calls.indexOf(last)) : calls).find(
    ({ direction }) => direction === "to person",
  );
  return {
    lastTalkedAt: last?.pickedUpAt ?? null,
    timesTalked: talks.length,
    missed: missed
      ? { at: missed.rangAt, reason: missed.reason, wasPickedUp: missed.status === "finished" }
      : null,
  };
}

type Rung = Pick<Call, "status" | "direction" | "reason" | "pickedUpAt" | "endedAt"> & {
  rangAt: Date;
};

/** 두 사람이 이야기를 나눈 통화인지예요. "지금 바빠" 하고 바로 끊은 전화는 아니에요. */
export function hasTalked({
  status,
  pickedUpAt,
  endedAt,
}: Pick<Call, "status" | "pickedUpAt" | "endedAt">): boolean {
  if (status !== "finished" || !pickedUpAt || !endedAt) return false;
  return endedAt.getTime() - pickedUpAt.getTime() >= SHORTEST_TALK_MS;
}

/**
 * 걸기로 한 전화를 이제 걸어요. 그새 취소하거나 뒤로 미뤘거나 다른 서버가 걸었으면 undefined예요. 둘 중 한
 * 명이 통화 중이면 Refusal을 던져요.
 */
export async function claim(db: Database, id: string, now = new Date()): Promise<Call | undefined> {
  const claiming = db.query<Call>(
    `update calls set status = 'ringing', rang_at = $2, alive_at = now()
     where id = $1 and status = 'planned' and planned_for <= $2 returning ${COLUMNS}`,
    [id, now],
  );
  return (await claiming.catch(refuseIfBusy))[0];
}

/** 걸 때가 됐지만 걸지 못하는 전화를 취소해요. 그새 뒤로 미뤘으면 그대로 둬요. */
export async function cancelDue(
  db: Database,
  id: string,
  endedBecause: string,
  now: Date,
): Promise<void> {
  await db.query(
    `update calls set status = 'cancelled', ended_because = $3
     where id = $1 and status = 'planned' and planned_for <= $2`,
    [id, now, endedBecause],
  );
}

/** 하고 있는 통화가 아직 살아 있다고 적어 둬요. */
export async function keepAlive(db: Database, ids: string[]): Promise<void> {
  await db.query("update calls set alive_at = now() where id = any($1::uuid[])", [ids]);
}

/** 서버가 갑자기 꺼지면 끝났다고 적을 수가 없어서, 한참 소식이 없는 통화를 대신 끝내 줘요. */
export async function endLostCalls(db: Database): Promise<void> {
  await db.query(
    `update calls set status = 'failed', ended_at = alive_at, ended_because = 'server stopped'
     where status in ('ringing', 'talking') and alive_at < now() - interval '1 minute'`,
  );
}

/** 끝났는데 아직 되짚지 않은 통화예요. */
export async function unreviewedCalls(db: Database): Promise<Call[]> {
  return db.query<Call>(
    `select ${COLUMNS} from calls where status = 'finished' and review is null
       and ended_at > now() - interval '3 days' order by ended_at`,
  );
}

/** 걸 때가 된 통화예요. */
export async function dueCalls(db: Database, now = new Date()): Promise<Call[]> {
  return db.query<Call>(
    `select ${COLUMNS} from calls where status = 'planned' and planned_for <= $1
     order by planned_for`,
    [now],
  );
}

export type CallChanges = Partial<
  Pick<
    Call,
    | "status"
    | "plannedFor"
    | "reason"
    | "rangAt"
    | "pickedUpAt"
    | "endedAt"
    | "endedBecause"
    | "briefing"
    | "transcript"
    | "review"
    | "feedback"
    | "providerCallId"
  >
>;

/** 사람을 빼면 통화도 함께 지워져요. 그새 없어진 통화면 undefined예요. */
export async function changeCall(
  db: Database,
  id: string,
  changes: CallChanges,
): Promise<Call | undefined> {
  const [call] = await update<Call>(db, "calls", { id }, columnsOf(changes), COLUMNS);
  return call;
}

/** 걸기로 한 전화만 바꿔요. 그새 걸기 시작했거나 취소했으면 그대로 두고 undefined를 돌려줘요. */
export async function changePlanned(
  db: Database,
  id: string,
  changes: CallChanges,
): Promise<Call | undefined> {
  const where = { id, status: "planned" };
  const [call] = await update<Call>(db, "calls", where, columnsOf(changes), COLUMNS);
  return call;
}

function columnsOf(changes: CallChanges) {
  return {
    status: changes.status,
    planned_for: changes.plannedFor,
    reason: changes.reason,
    rang_at: changes.rangAt,
    picked_up_at: changes.pickedUpAt,
    ended_at: changes.endedAt,
    ended_because: changes.endedBecause,
    briefing: changes.briefing,
    transcript: changes.transcript && JSON.stringify(changes.transcript),
    review: changes.review && JSON.stringify(changes.review),
    feedback: changes.feedback,
    provider_call_id: changes.providerCallId,
  };
}
