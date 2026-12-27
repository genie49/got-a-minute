import { readdir, readFile } from "node:fs/promises";
import type { Database } from "./database.ts";

const MIGRATIONS = new URL("./migrations/", import.meta.url);
/** 서버 두 대가 동시에 켜져도 한 대만 구조를 바꾸게 하는 자물쇠 번호예요. */
const LOCK = 20261225;

/**
 * Supabase는 public에 있는 표를 공개 API로도 열어 줘서, 표마다 줄 보안을 켜 둬요. 규칙이 하나도 없으면 표를 만든
 * 우리만 읽고 쓸 수 있어요.
 */
const SHUT_OTHERS_OUT = `do $$
declare open_table regclass;
begin
  for open_table in
    select oid from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity
      and relowner = (select oid from pg_roles where rolname = current_user)
  loop
    execute format('alter table %s enable row level security', open_table);
  end loop;
end $$`;

/** 아직 적용하지 않은 구조 변경을 이름 순서대로 적용해요. */
export async function migrate(db: Database): Promise<string[]> {
  const files = (await readdir(MIGRATIONS)).filter((name) => name.endsWith(".sql")).sort();
  return db.transaction(async (db) => {
    await db.query("select pg_advisory_xact_lock($1)", [LOCK]);
    await db.query(
      "create table if not exists migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const done = new Set(
      (await db.query<{ name: string }>("select name from migrations")).map(({ name }) => name),
    );
    const waiting = files.filter((name) => !done.has(name));
    for (const name of waiting) {
      await db.query(await readFile(new URL(name, MIGRATIONS), "utf8"));
      await db.query("insert into migrations (name) values ($1)", [name]);
    }
    await db.query(SHUT_OTHERS_OUT);
    return waiting;
  });
}
