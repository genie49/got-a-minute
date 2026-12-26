import { type Database, only } from "../database/database.ts";
import { type Friend, friendsIn } from "../group/friends.ts";
import { type Group, groupWithId } from "../group/groups.ts";
import { type Person, peopleIn, relationshipsIn } from "../group/people.ts";
import type { Call } from "./calls.ts";

/** 통화하는 두 사람과, 둘 다 아는 나머지 사람들이에요. */
export interface PeopleOnCall {
  group: Group;
  friend: Friend;
  person: Person;
  /** 그룹의 다른 사용자와, 통화하는 사용자와 어떤 사이인지 */
  others: { person: Person; relationship: string }[];
  otherFriend: Friend | undefined;
}

export async function peopleOn(
  db: Database,
  { friendId, personId }: Pick<Call, "friendId" | "personId">,
): Promise<PeopleOnCall> {
  const { groupId } = only(
    await db.query<{ groupId: string }>(
      `select people.group_id as "groupId" from people
       join friends on friends.group_id = people.group_id
       where people.id = $1 and friends.id = $2`,
      [personId, friendId],
    ),
  );
  const people = await peopleIn(db, groupId);
  const friends = await friendsIn(db, groupId);
  const relationships = await relationshipsIn(db, groupId);
  const relationshipWith = (id: string) =>
    relationships.find(({ one, other }) =>
      [id, personId].every((side) => side === one || side === other),
    )?.description ?? "";
  return {
    group: await groupWithId(db, groupId),
    friend: only(friends.filter(({ id }) => id === friendId)),
    person: only(people.filter(({ id }) => id === personId)),
    others: people
      .filter(({ id }) => id !== personId)
      .map((person) => ({ person, relationship: relationshipWith(person.id) })),
    otherFriend: friends.find(({ id }) => id !== friendId),
  };
}
