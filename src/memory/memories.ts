import { type Database, only, update } from "../database/database.ts";

/** 친구가 기억하는 일 하나예요. */
export interface Memory {
  id: string;
  friendId: string;
  /** 누구에 대한 일인지예요. null이면 친구가 한 자기 이야기예요. */
  about: string | null;
  what: string;
  /** 그 일이 있거나 있을 날. YYYY-MM-DD */
  happensOn: string | null;
  /** 사는 곳이나 가족처럼 일 년 뒤에도 그대로일 일 */
  isLasting: boolean;
  /** 본인에게만 꺼내는 일 */
  isPrivate: boolean;
  /** 말해 준 사람. null이면 호스트가 넣었어요. */
  toldBy: string | null;
  callId: string | null;
  learnedOn: string;
  /** 바뀌었거나 틀린 것으로 밝혀졌어요. */
  isOutdated: boolean;
  /** 그날이 지났고, 어떻게 됐는지도 들었어요. */
  isOver: boolean;
}

export type NewMemory = Pick<Memory, "about" | "what" | "learnedOn"> &
  Partial<Pick<Memory, "happensOn" | "isLasting" | "isPrivate" | "toldBy" | "callId">>;
export type MemoryChanges = Partial<
  Pick<
    Memory,
    "about" | "what" | "happensOn" | "isLasting" | "isPrivate" | "toldBy" | "isOutdated" | "isOver"
  >
>;

/** 비밀로 하기로 한 일은 말해 준 사람에게만 보여요. 말하지 말라고 적는 것만으로는 새어 나가요. */
export function canHear(memory: Memory, personId: string): boolean {
  return !memory.isPrivate || confidantOf(memory) === personId;
}

/** 비밀을 나눈 사람이에요. 누가 말해 줬는지 모르면 본인이에요. */
export function confidantOf({ toldBy, about }: Memory): string | null {
  return toldBy ?? about;
}

const COLUMNS = `id, friend_id as "friendId", about, what,
  to_char(happens_on, 'YYYY-MM-DD') as "happensOn", is_lasting as "isLasting",
  is_private as "isPrivate",
  told_by as "toldBy", call_id as "callId", to_char(learned_on, 'YYYY-MM-DD') as "learnedOn",
  outdated_at is not null as "isOutdated", is_over as "isOver"`;

export async function remember(db: Database, friendId: string, memory: NewMemory): Promise<Memory> {
  return only(
    await db.query<Memory>(
      `insert into memories
         (friend_id, about, what, happens_on, is_lasting, is_private, told_by, call_id, learned_on)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning ${COLUMNS}`,
      [
        friendId,
        memory.about,
        memory.what,
        memory.happensOn ?? null,
        memory.isLasting ?? false,
        memory.isPrivate ?? false,
        memory.toldBy ?? null,
        memory.callId ?? null,
        memory.learnedOn,
      ],
    ),
  );
}

/** 친구가 지금 맞다고 알고 있는 일이에요. 먼저 적은 것부터예요. */
export async function memoriesOf(
  db: Database,
  friendId: string,
  { withOutdated = false } = {},
): Promise<Memory[]> {
  return db.query<Memory>(
    `select ${COLUMNS} from memories where friend_id = $1 and (outdated_at is null or $2)
     order by nth`,
    [friendId, withOutdated],
  );
}

/** 이 친구의 기억이 아니면 undefined예요. */
export async function changeMemory(
  db: Database,
  friendId: string,
  id: string,
  changes: MemoryChanges,
): Promise<Memory | undefined> {
  const { isOutdated } = changes;
  const values = {
    about: changes.about,
    what: changes.what,
    happens_on: changes.happensOn,
    is_lasting: changes.isLasting,
    is_private: changes.isPrivate,
    told_by: changes.toldBy,
    outdated_at: isOutdated ? new Date() : isOutdated === false ? null : undefined,
    is_over: changes.isOver,
  };
  const where = { id, friend_id: friendId };
  const [memory] = await update<Memory>(db, "memories", where, values, COLUMNS);
  return memory;
}

/**
 * 이제 이 사람에게만 말해요. 호스트가 두 친구에게 함께 알려 준 일이면 다른 친구도 말할 수 있어서, 똑같이 적힌
 * 기억을 모두 가려요.
 */
export async function hush(db: Database, id: string, confidantId: string): Promise<void> {
  await db.query(
    `update memories set is_private = true, told_by = $2
     where not is_private
       and (id = $1 or (about, what) = (select about, what from memories where id = $1))`,
    [id, confidantId],
  );
}

/**
 * 아예 없던 일로 해요. 바뀐 사실은 지우지 말고 isOutdated로 남겨요. 이 친구의 기억이 아니면 false를
 * 돌려줘요.
 */
export async function forget(db: Database, friendId: string, id: string): Promise<boolean> {
  const forgotten = await db.query(
    "delete from memories where id = $1 and friend_id = $2 returning id",
    [id, friendId],
  );
  return forgotten.length > 0;
}
