import { Pool, type PoolClient, type PoolConfig, type QueryResultRow } from "pg";

export interface Database {
  query<Row extends QueryResultRow>(sql: string, values?: unknown[]): Promise<Row[]>;
  /** 안에서 한 일이 모두 되거나 모두 안 되게 해요. */
  transaction<Result>(work: (db: Database) => Promise<Result>): Promise<Result>;
  close(): Promise<void>;
}

/** 연결이 소리 없이 끊기면 대답이 영영 오지 않아요. 이만큼 기다렸으면 실패한 것으로 봐요. */
const PATIENCE = { connectionTimeoutMillis: 10_000, query_timeout: 30_000 };

/** Supabase는 연결을 15개까지 받아요. 배포할 때 겹치는 서버 두 대와 관리 명령이 함께 붙어도 넘지 않아야 해요. */
const MOST_CONNECTIONS = 5;

export function connect(config: PoolConfig): Database {
  const pool = new Pool({ ...PATIENCE, max: MOST_CONNECTIONS, ...config });
  // 끊긴 연결은 버리고 다음에 새로 연결하면 돼요. 끊겼다는 소식을 듣는 곳이 없으면 프로세스가 죽어요. 쉬는
  // 연결은 pool이, 빌려 간 연결은 빌린 쪽이 들어야 해요.
  const noteLost = (error: Error) => console.error("데이터베이스 연결이 끊겼어요:", error.message);
  pool.on("error", noteLost);
  return {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      return (await pool.query<Row>(sql, values)).rows;
    },
    async transaction(work) {
      const client = await pool.connect();
      client.on("error", noteLost);
      let isStuck = false;
      try {
        await client.query("begin");
        const result = await work(within(client));
        await client.query("commit");
        return result;
      } catch (error) {
        await client.query("rollback").catch((error: Error) => {
          // 하다 만 일이 남은 연결이라, 돌려주면 다음 일이 거기에 섞여요.
          isStuck = true;
          noteLost(error);
        });
        throw error;
      } finally {
        client.off("error", noteLost);
        client.release(isStuck);
      }
    },
    close: () => pool.end(),
  };
}

function within(client: PoolClient): Database {
  const db: Database = {
    async query<Row extends QueryResultRow>(sql: string, values?: unknown[]) {
      return (await client.query<Row>(sql, values)).rows;
    },
    transaction: (work) => work(db),
    close: () => Promise.resolve(),
  };
  return db;
}

/**
 * 맞는 줄에서 준 칸만 고치고, 고친 줄을 돌려줘요. undefined인 칸은 그대로 둬요. 읽어 둔 값으로 나머지 칸까지
 * 다시 쓰면, 그새 다른 칸을 고친 것이 사라져요.
 */
export async function update<Row extends QueryResultRow>(
  db: Database,
  table: string,
  where: Record<string, string>,
  values: Record<string, unknown>,
  returning: string,
): Promise<Row[]> {
  const params: unknown[] = [];
  const equal = (columns: Record<string, unknown>) =>
    Object.entries(columns)
      .filter(([, value]) => value !== undefined)
      .map(([column, value]) => `${column} = $${params.push(value)}`);
  // 고칠 칸이 하나도 없어도 지금 모습을 돌려줘요.
  const sets = ["id = id", ...equal(values)].join(", ");
  const sql = `update ${table} set ${sets} where ${equal(where).join(" and ")} returning ${returning}`;
  return db.query<Row>(sql, params);
}

/** 하나만 있어야 하는 것이 이미 있어서 넣지 못했어요. */
export function isDuplicate(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "23505";
}

/** 꼭 한 줄이 나와야 하는 질문에 써요. */
export function only<Row>(rows: Row[]): Row {
  const [row] = rows;
  if (!row || rows.length > 1) throw new Error(`한 줄이어야 하는데 ${rows.length}줄이 나왔어요.`);
  return row;
}
