import { type Database, only, update } from "../database/database.ts";
import { phoneNumber } from "./phone-number.ts";

export interface Person {
  id: string;
  groupId: string;
  name: string;
  /** 친구가 전화에서 부르는 이름. 영어 목소리가 읽을 수 있게 영어 글자로 적어요. */
  goesBy: string;
  phone: string;
  /** 하는 일, 좋아하는 것처럼 누구나 알아도 되는 것. 두 친구가 다른 사람과 통화할 때도 봐요. */
  about: string;
  birthday: string | null;
  /** 이루고 싶은 것, 한가한 때처럼 호스트만 보고 친구에게는 알려 주지 않는 것 */
  hostNotes: string;
  /** 친구가 이 사람에게 말하는 빠르기. 100이 목소리의 원래 빠르기예요. */
  talkSpeed: number;
  /** 친구가 먼저 걸지 않는 기간. 언제까지인지 정하지 않았으면 until이 null이에요. */
  noCalls: { from: string; until: string | null } | null;
  /** 친구가 건 통화를 녹음해도 된다고 본인이 말했는지. 호스트가 짐작해서 켜지 않게 pnpm admin으로만 바꿔요. */
  isRecorded: boolean;
}

/** 1분에 130낱말쯤이에요. 원래 빠르기인 175낱말은 처음에 알아듣기 벅차요. */
const STARTING_TALK_SPEED = 75;

export type NewPerson = Pick<Person, "name" | "goesBy" | "phone"> &
  Partial<Pick<Person, "about" | "birthday" | "hostNotes" | "talkSpeed" | "noCalls">>;
export type PersonChanges = Partial<Omit<Person, "id" | "groupId">>;

const COLUMNS = `id, group_id as "groupId", name, goes_by as "goesBy", phone, about,
  to_char(birthday, 'YYYY-MM-DD') as birthday, host_notes as "hostNotes",
  talk_speed as "talkSpeed", is_recorded as "isRecorded",
  case when no_calls_from is not null then json_build_object(
    'from', to_char(no_calls_from, 'YYYY-MM-DD'), 'until', to_char(no_calls_until, 'YYYY-MM-DD')
  ) end as "noCalls"`;

export async function addPerson(db: Database, groupId: string, person: NewPerson): Promise<Person> {
  return only(
    await db.query<Person>(
      `insert into people (group_id, name, goes_by, phone, about, birthday, host_notes,
         no_calls_from, no_calls_until, talk_speed)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) returning ${COLUMNS}`,
      [
        groupId,
        person.name,
        person.goesBy,
        phoneNumber(person.phone),
        person.about ?? "",
        person.birthday ?? null,
        person.hostNotes ?? "",
        person.noCalls?.from ?? null,
        person.noCalls?.until ?? null,
        person.talkSpeed ?? STARTING_TALK_SPEED,
      ],
    ),
  );
}

export async function peopleIn(db: Database, groupId: string): Promise<Person[]> {
  return db.query<Person>(
    `select ${COLUMNS} from people where group_id = $1 order by name, created_at`,
    [groupId],
  );
}

export async function personWithId(db: Database, id: string): Promise<Person> {
  return only(await db.query<Person>(`select ${COLUMNS} from people where id = $1`, [id]));
}

export async function personWithPhone(
  db: Database,
  groupId: string,
  phone: string,
): Promise<Person | undefined> {
  const [person] = await db.query<Person>(
    `select ${COLUMNS} from people where group_id = $1 and phone = $2`,
    [groupId, phoneNumber(phone)],
  );
  return person;
}

export async function changePerson(
  db: Database,
  { id }: Pick<Person, "id">,
  changes: PersonChanges,
): Promise<Person> {
  const { phone, noCalls } = changes;
  const values = {
    name: changes.name,
    goes_by: changes.goesBy,
    phone: phone === undefined ? undefined : phoneNumber(phone),
    about: changes.about,
    birthday: changes.birthday,
    host_notes: changes.hostNotes,
    talk_speed: changes.talkSpeed,
    is_recorded: changes.isRecorded,
    no_calls_from: noCalls === null ? null : noCalls?.from,
    no_calls_until: noCalls === null ? null : noCalls?.until,
  };
  return only(await update<Person>(db, "people", { id }, values, COLUMNS));
}

/** 이날은 친구가 먼저 걸지 않기로 했는지예요. */
export function isResting({ noCalls }: Person, date: string): boolean {
  if (!noCalls || date < noCalls.from) return false;
  return noCalls.until === null || date <= noCalls.until;
}

/** 통화 기록, 기억, 학습 기록까지 이 사람에 대한 것을 모두 지워요. */
export async function removePerson(db: Database, id: string): Promise<void> {
  await db.transaction(async (db) => {
    // 비밀은 말해 준 사람에게만 보여요. 그 사람이 없어졌다고 깜짝 파티가 주인공에게 새어 나가면 안 돼요.
    await db.query("delete from memories where told_by = $1 and is_private", [id]);
    await db.query("delete from people where id = $1", [id]);
  });
}

export interface Relationship {
  one: string;
  other: string;
  description: string;
}

/** 두 사람이 어떤 사이인지 적어요. 빈 글을 주면 지워요. */
export async function relate(db: Database, relationship: Relationship): Promise<void> {
  const [one, other] = [relationship.one, relationship.other].sort();
  if (!relationship.description) {
    await db.query("delete from relationships where one = $1 and other = $2", [one, other]);
    return;
  }
  await db.query(
    `insert into relationships (one, other, description) values ($1, $2, $3)
     on conflict (one, other) do update set description = excluded.description`,
    [one, other, relationship.description],
  );
}

export async function relationshipsIn(db: Database, groupId: string): Promise<Relationship[]> {
  return db.query<Relationship>(
    `select one, other, description from relationships
     join people on people.id = relationships.one where people.group_id = $1`,
    [groupId],
  );
}
