import type { Database } from "../database/database.ts";
import { type Clue, follow, type Level, UNKNOWN_LEVEL } from "./level.ts";

/** 수준을 짐작하게 해 주는 것을 하나 남겨요. */
export async function addClue(
  db: Database,
  personId: string,
  { from, value, words, at }: Clue,
  callId: string | null = null,
): Promise<void> {
  await db.query(
    `insert into level_clues (person_id, call_id, "from", value, words, at)
     values ($1, $2, $3, $4, $5, $6)`,
    [personId, callId, from, value, words ?? null, at],
  );
}

/** 시험 등급이나 짐작을 남겨요. 같은 날 같은 것을 다시 적으면, 잘못 적은 앞의 것을 대신해요. */
export async function noteLevel(db: Database, personId: string, clue: Clue): Promise<void> {
  await db.transaction(async (db) => {
    await db.query(`delete from level_clues where person_id = $1 and "from" = $2 and at = $3`, [
      personId,
      clue.from,
      clue.at,
    ]);
    await addClue(db, personId, clue);
  });
}

/** 실마리 하나와, 그것까지 받아들였을 때의 수준이에요. */
export interface LevelPoint extends Clue {
  level: Level;
}

/** 수준이 지나온 길이에요. 오래된 것부터예요. */
export async function levelHistory(db: Database, personId: string): Promise<LevelPoint[]> {
  const clues = await db.query<Omit<Clue, "words"> & { words: number | null }>(
    `select "from", value, words, at from level_clues where person_id = $1 order by at, id`,
    [personId],
  );
  const known = clues.map(({ words, ...clue }): Clue => (words ? { ...clue, words } : clue));
  const levels = follow(known);
  return known.flatMap((clue, index) => {
    const level = levels[index];
    return level ? [{ ...clue, level }] : [];
  });
}

export async function levelNow(db: Database, personId: string): Promise<Level> {
  return (await levelHistory(db, personId)).at(-1)?.level ?? UNKNOWN_LEVEL;
}
