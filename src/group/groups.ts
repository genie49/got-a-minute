import { createHash, randomBytes } from "node:crypto";
import { type Database, only, update } from "../database/database.ts";

export interface Group {
  id: string;
  name: string;
  timezone: string;
  /** 이 시각 사이에만 전화를 걸어요. 그룹의 시간대로 적어요. */
  callsFrom: string;
  callsUntil: string;
  /** 사용자 한 명에게 하루에 걸 수 있는 횟수 */
  callsPerDay: number;
  /** 통화 한 번의 가장 긴 시간 */
  callMinutes: number;
  /** 그룹 전체가 한 달에 걸 수 있는 시간 */
  monthlyMinutes: number;
}

export type GroupChanges = Partial<Omit<Group, "id">>;

const COLUMNS = `id, name, timezone,
  to_char(calls_from, 'HH24:MI') as "callsFrom", to_char(calls_until, 'HH24:MI') as "callsUntil",
  calls_per_day as "callsPerDay", call_minutes as "callMinutes", monthly_minutes as "monthlyMinutes"`;

/** 그룹을 만들어요. 키는 다시 볼 수 없으니 이때 한 번 전해 줘야 해요. */
export async function createGroup(
  db: Database,
  name: string,
): Promise<{ group: Group; key: string }> {
  const key = newKey();
  const rows = await db.query<Group>(
    `insert into groups (name, key_hash) values ($1, $2) returning ${COLUMNS}`,
    [name, hashOf(key)],
  );
  return { group: only(rows), key };
}

/** 키가 샜을 때 새 키로 바꿔요. 예전 키는 바로 못 쓰게 돼요. */
export async function renewKey(db: Database, groupId: string): Promise<string> {
  const key = newKey();
  only(
    await db.query("update groups set key_hash = $2 where id = $1 returning id", [
      groupId,
      hashOf(key),
    ]),
  );
  return key;
}

export async function groupWithKey(db: Database, key: string): Promise<Group | undefined> {
  const [group] = await db.query<Group>(`select ${COLUMNS} from groups where key_hash = $1`, [
    hashOf(key),
  ]);
  return group;
}

export async function groupsIn(db: Database): Promise<Group[]> {
  return db.query<Group>(`select ${COLUMNS} from groups order by created_at`);
}

export async function groupWithId(db: Database, id: string): Promise<Group> {
  return only(await db.query<Group>(`select ${COLUMNS} from groups where id = $1`, [id]));
}

export async function changeGroup(db: Database, id: string, changes: GroupChanges): Promise<Group> {
  const values = {
    name: changes.name,
    timezone: changes.timezone,
    calls_from: changes.callsFrom,
    calls_until: changes.callsUntil,
    calls_per_day: changes.callsPerDay,
    call_minutes: changes.callMinutes,
    monthly_minutes: changes.monthlyMinutes,
  };
  return only(await update<Group>(db, "groups", { id }, values, COLUMNS));
}

/** 때는 Node와 PostgreSQL이 함께 셈해서, 둘 다 아는 이름이어야 해요. */
export async function isTimezone(db: Database, name: string): Promise<boolean> {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
  } catch {
    return false;
  }
  const known = await db.query("select 1 from pg_timezone_names where lower(name) = lower($1)", [
    name,
  ]);
  return known.length > 0;
}

function newKey(): string {
  return `gam_${randomBytes(32).toString("base64url")}`;
}

function hashOf(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
