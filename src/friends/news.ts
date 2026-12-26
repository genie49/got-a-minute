import { type Database, only } from "../database/database.ts";

/** 친구에게 있었던 일 하나예요. */
export interface News {
  id: string;
  friendId: string;
  /** 이어지는 이야기를 묶는 이름 */
  topic: string;
  /** 이날부터 친구가 아는 일이에요. YYYY-MM-DD로 적어요. */
  since: string;
  /** 친구가 직접 말하듯 영어 일인칭으로 적은 글 */
  what: string;
}

export type NewNews = Pick<News, "topic" | "since" | "what">;

/** 한 이야기의 흐름이에요. 오래된 일부터 적고, 그 사람에게 이미 말했는지도 담아요. */
export interface Story {
  topic: string;
  parts: (News & { isTold: boolean })[];
}

const COLUMNS = `news.id, friend_id as "friendId", topic, to_char(since, 'YYYY-MM-DD') as since, what`;

/**
 * 같은 이야기의 같은 날 소식이 이미 있으면 새 글로 바꿔요. 바뀐 글은 앞의 것을 들은 사람에게도 새 소식이에요.
 */
export async function writeNews(db: Database, friendId: string, news: NewNews): Promise<News> {
  const values = [friendId, news.topic, news.since, news.what];
  return db.transaction(async (db) => {
    await db.query(
      `delete from told using news where news.id = told.news_id
         and friend_id = $1 and topic = $2 and since = $3 and what <> $4`,
      values,
    );
    return only(
      await db.query<News>(
        `insert into news (friend_id, topic, since, what) values ($1, $2, $3, $4)
         on conflict (friend_id, topic, since) do update set what = excluded.what
         returning ${COLUMNS}`,
        values,
      ),
    );
  });
}

export async function newsOf(db: Database, friendId: string): Promise<News[]> {
  return db.query<News>(`select ${COLUMNS} from news where friend_id = $1 order by since, topic`, [
    friendId,
  ]);
}

/** 이 친구의 소식이 아니면 지우지 않고 false를 돌려줘요. */
export async function removeNews(db: Database, friendId: string, id: string): Promise<boolean> {
  const removed = await db.query("delete from news where id = $1 and friend_id = $2 returning id", [
    id,
    friendId,
  ]);
  return removed.length > 0;
}

/** 소식마다 누구에게 이미 말했는지예요. */
export async function toldTo(db: Database, friendId: string): Promise<Map<string, string[]>> {
  const rows = await db.query<{ id: string; people: string[] }>(
    `select news.id, array_agg(person_id::text) as people from news
     join told on told.news_id = news.id where friend_id = $1 group by news.id`,
    [friendId],
  );
  return new Map(rows.map(({ id, people }) => [id, people]));
}

/** 오늘까지 있었던 일이에요. 가장 최근에 새 소식이 생긴 이야기부터예요. */
export async function storiesFor(
  db: Database,
  friendId: string,
  personId: string,
  today: string,
): Promise<Story[]> {
  const news = await db.query<News & { isTold: boolean }>(
    `select ${COLUMNS}, told.person_id is not null as "isTold" from news
     left join told on told.news_id = news.id and told.person_id = $2
     where friend_id = $1 and since <= $3 order by since, topic`,
    [friendId, personId, today],
  );
  const stories = Map.groupBy(news, ({ topic }) => topic);
  return [...stories]
    .map(([topic, parts]) => ({ topic, parts }))
    .toSorted((a, b) => (latest(b)?.since ?? "").localeCompare(latest(a)?.since ?? ""));
}

export function latest(story: Story): (News & { isTold: boolean }) | undefined {
  return story.parts.at(-1);
}

export async function markTold(
  db: Database,
  newsIds: string[],
  personId: string,
  callId: string | null,
): Promise<void> {
  await db.query(
    `insert into told (news_id, person_id, call_id)
     select id, $2, $3 from news where id = any($1::uuid[]) on conflict do nothing`,
    [newsIds, personId, callId],
  );
}
