import type { Database } from "../database/database.ts";

const OF_FRIENDS = "friend_id in (select id from friends where group_id = $1)";
/** 친구가 읽는 글이에요. */
const TEXTS = [
  { table: "friends", column: "card", where: "group_id = $1" },
  { table: "people", column: "about", where: "group_id = $1" },
  {
    table: "relationships",
    column: "description",
    where: "one in (select id from people where group_id = $1)",
  },
  { table: "news", column: "topic", where: OF_FRIENDS },
  { table: "news", column: "what", where: OF_FRIENDS },
  { table: "memories", column: "what", where: OF_FRIENDS },
  { table: "calls", column: "reason", where: OF_FRIENDS },
];

/**
 * 사용자나 친구의 이름을 바꿀 때, 그 이름으로 적어 둔 글도 함께 고쳐요. 그대로 두면 친구가 옛 이름을 다른
 * 사람으로 알아요.
 */
export async function renameInTexts(
  db: Database,
  groupId: string,
  from: string,
  to: string,
): Promise<void> {
  // "Min"을 바꿀 때 "Minho"나 "Min-ji"는 다른 사람이고, "Min K"라고 불리는 사람이 있으면 그 이름도 그대로 둬요.
  const longer = await db.query<{ name: string }>(
    `select goes_by as name from people where group_id = $1 and position($2 in goes_by) > 0
     union select name from friends where group_id = $1 and position($2 in name) > 0`,
    [groupId, from],
  );
  const isOther = longer
    .filter(({ name }) => name !== from)
    .map(({ name }) => {
      const end = name.indexOf(from) + from.length;
      return `(?!(?<=${plain(name.slice(0, end))})${plain(name.slice(end))}(?![[:alpha:]-]))`;
    });
  const whole = `(?<![[:alpha:]-])${plain(from)}(?![[:alpha:]-])${isOther.join("")}`;
  for (const { table, column, where } of TEXTS) {
    await db.query(
      `update ${table} set ${column} = regexp_replace(${column}, $2, $3, 'g')
       where ${where} and ${column} ~ $2`,
      [groupId, whole, to],
    );
  }
}

/** 이름에는 영어 글자, 빈칸, 그리고 .'-만 들어가요. 정규식에서 뜻이 있는 것은 점뿐이에요. */
function plain(name: string): string {
  return name.replaceAll(".", "\\.");
}
