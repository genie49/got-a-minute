import { PGlite, type Transaction } from "@electric-sql/pglite";
import type { QueryResultRow } from "pg";
import type { Database } from "./database.ts";
import { migrate } from "./migrate.ts";

/** 테스트에서 쓰는 진짜 PostgreSQL이에요. 프로세스 안에서 돌고 끝나면 사라져요. */
export async function pretendDatabase(): Promise<Database> {
  const pglite = await PGlite.create();
  const db: Database = {
    ...asking(pglite),
    transaction: (work) => pglite.transaction((tx) => work(within(tx))),
    close: () => pglite.close(),
  };
  await migrate(db);
  return db;
}

function within(tx: Transaction): Database {
  const db: Database = {
    ...asking(tx),
    transaction: (work) => work(db),
    close: () => Promise.resolve(),
  };
  return db;
}

function asking(pglite: PGlite | Transaction): Pick<Database, "query"> {
  return {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      if (values) return (await pglite.query<Row>(sql, values)).rows;
      // 문장 여러 개는 값 없이 줄 때만 한꺼번에 실행할 수 있어요.
      return ((await pglite.exec(sql)).at(-1)?.rows ?? []) as Row[];
    },
  };
}
