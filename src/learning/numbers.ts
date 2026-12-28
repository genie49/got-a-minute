import type { Database } from "../database/database.ts";
import type { Level } from "./level.ts";
import { levelFromCalls } from "./level-clues.ts";

/** 누구나 보는 기록에 싣는 통화 한 번의 숫자예요. 누구인지와 무슨 말을 했는지는 들어가지 않아요. */
export interface Numbers {
  friend: string;
  /** 영어로 한 낱말 수 */
  words: number;
  /** 이 통화까지 들어 보고 짐작한 말하기 수준. 아직 짐작할 만큼 말하지 않았으면 없어요. */
  level: Level | null;
}

/** 전화 사업자가 붙인 이름으로 찾아요. 그런 통화가 없거나 아직 되짚지 않았으면 undefined예요. */
export async function numbersOf(
  db: Database,
  providerCallId: string,
): Promise<Numbers | undefined> {
  const [call] = await db.query<{
    friend: string;
    personId: string;
    endedAt: Date;
    words: number | null;
  }>(
    `select friends.name as friend, person_id as "personId", ended_at as "endedAt",
       case when status = 'finished' then (review->'talk'->>'words')::int else 0 end as words
     from calls join friends on friends.id = friend_id
     where provider_call_id = $1 and ended_at is not null`,
    [providerCallId],
  );
  if (!call || call.words === null) return undefined;
  const { friend, personId, endedAt, words } = call;
  return { friend, words, level: await levelFromCalls(db, personId, endedAt) };
}
