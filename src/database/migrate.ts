import { readdir, readFile } from "node:fs/promises";
import type { Database } from "./database.ts";

const MIGRATIONS = new URL("./migrations/", import.meta.url);
/** 서버 두 대가 동시에 켜져도 한 대만 구조를 바꾸게 하는 자물쇠 번호예요. */
const LOCK = 20261225;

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
    return waiting;
  });
}
