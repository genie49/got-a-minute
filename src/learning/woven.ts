import type { Database } from "../database/database.ts";

/** 이 통화에 섞을 표현을 정해요. 이미 정한 것이 있으면 바꿔요. */
export async function weave(db: Database, callId: string, expressionIds: string[]): Promise<void> {
  await db.transaction(async (db) => {
    await db.query("delete from woven where call_id = $1", [callId]);
    await db.query(
      "insert into woven (call_id, expression_id) select $1, unnest($2::uuid[]) on conflict do nothing",
      [callId, expressionIds],
    );
  });
}

/** 아직 걸지 않은 통화마다, 섞어 달라고 미리 정해 둔 표현이에요. */
export async function plannedPhrases(
  db: Database,
  groupId: string,
): Promise<Map<string, string[]>> {
  const rows = await db.query<{ callId: string; says: string[] }>(
    `select woven.call_id as "callId", array_agg(say order by say) as says
     from woven
     join calls on calls.id = woven.call_id and calls.status = 'planned'
     join friends on friends.id = calls.friend_id and friends.group_id = $1
     join expressions on expressions.id = woven.expression_id
     group by woven.call_id`,
    [groupId],
  );
  return new Map(rows.map(({ callId, says }) => [callId, says]));
}

/** 이 통화에 섞기로 한 표현의 id예요. */
export async function wovenIn(db: Database, callId: string): Promise<Set<string>> {
  const rows = await db.query<{ id: string }>(
    "select expression_id as id from woven where call_id = $1",
    [callId],
  );
  return new Set(rows.map(({ id }) => id));
}
