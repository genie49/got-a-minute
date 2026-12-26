import { type Database, only, update } from "../database/database.ts";
import { phoneNumber } from "./phone-number.ts";

export interface Friend {
  id: string;
  groupId: string;
  name: string;
  gender: "woman" | "man";
  phone: string | null;
  voiceId: string;
  /** 이 친구가 어떤 사람인지 적은 글이에요. 친구에게 말하듯 "You are …"로 써요. */
  card: string;
}

export type NewFriend = Omit<Friend, "id" | "groupId">;
export type FriendChanges = Partial<NewFriend>;

const COLUMNS = `id, group_id as "groupId", name, gender, phone, voice_id as "voiceId", card`;

export async function addFriend(db: Database, groupId: string, friend: NewFriend): Promise<Friend> {
  return only(
    await db.query<Friend>(
      `insert into friends (group_id, name, gender, phone, voice_id, card)
       values ($1, $2, $3, $4, $5, $6) returning ${COLUMNS}`,
      [
        groupId,
        friend.name,
        friend.gender,
        friend.phone && phoneNumber(friend.phone),
        friend.voiceId,
        friend.card,
      ],
    ),
  );
}

export async function friendsIn(db: Database, groupId: string): Promise<Friend[]> {
  return db.query<Friend>(`select ${COLUMNS} from friends where group_id = $1 order by name`, [
    groupId,
  ]);
}

/** 전화번호가 있는 모든 그룹의 친구예요. 걸려 오는 전화를 기다릴 때 써요. */
export async function friendsWithPhones(db: Database): Promise<(Friend & { phone: string })[]> {
  return db.query(`select ${COLUMNS} from friends where phone is not null order by phone`);
}

export async function changeFriend(
  db: Database,
  { id }: Pick<Friend, "id">,
  changes: FriendChanges,
): Promise<Friend> {
  const { phone } = changes;
  const values = {
    name: changes.name,
    gender: changes.gender,
    phone: typeof phone === "string" ? phoneNumber(phone) : phone,
    voice_id: changes.voiceId,
    card: changes.card,
  };
  return only(await update<Friend>(db, "friends", { id }, values, COLUMNS));
}
