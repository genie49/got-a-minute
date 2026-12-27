import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { mock, type TestContext, test } from "node:test";
import type { ClientBase, PoolConfig } from "pg";
import { connect } from "./database.ts";
import { pretendDatabase } from "./pretend.ts";

/** 일을 시키면 연결이 끊기는 PostgreSQL이에요. */
class LostClient extends EventEmitter {
  connect(onConnected: () => void): void {
    onConnected();
  }

  query(sql: string): Promise<unknown> {
    if (sql === "begin") return Promise.resolve({ rows: [] });
    return new Promise((_, reject) => {
      // 진짜 연결도 하던 질문과 따로, 끊겼다는 소식을 한 번 더 알려요.
      setImmediate(() => {
        this.emit("error", new Error("Connection terminated unexpectedly"));
        reject(new Error(`${sql}: Connection terminated`));
      });
    });
  }

  end(): void {}
}

/** 스스로는 아무 대답도 하지 않는 데이터베이스에 일을 시켜요. */
async function askSilent(t: TestContext) {
  const silent = createServer().listen(0, "127.0.0.1");
  t.after(() => silent.close());
  await once(silent, "listening");
  mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => mock.timers.reset());
  const { port } = silent.address() as AddressInfo;
  const asking = connect({ host: "127.0.0.1", port }).query("select 1");
  const [socket] = (await once(silent, "connection")) as [Socket];
  t.after(() => socket.destroy());
  await once(socket, "data");
  return { asking, socket };
}

// 기다리는 시간을 정해 두지 않으면 이 시험도 한없이 기다려서, 시험이 끝날 때를 따로 정해요.
const LIMIT = { timeout: 5_000 };

test("데이터베이스에 이어지지 않으면 한없이 기다리지 않아요", LIMIT, async (t) => {
  const { asking } = await askSilent(t);
  mock.timers.tick(10_000);
  await assert.rejects(asking, /timeout/);
});

test("이어진 데이터베이스가 대답하지 않아도 한없이 기다리지 않아요", LIMIT, async (t) => {
  const { asking, socket } = await askSilent(t);
  // 로그인됐고(R) 일을 받을 준비가 됐다는(Z) 답이에요.
  socket.write("R\0\0\0\x08\0\0\0\0Z\0\0\0\x05I");
  await once(socket, "data");
  mock.timers.tick(30_000);
  await assert.rejects(asking, /timeout/);
});

test("하던 일을 되돌리지 못한 연결은 다시 쓰지 않아요", async (t) => {
  t.after(() => mock.restoreAll());
  mock.method(console, "error", () => {});
  let connected = 0;
  class StuckClient extends EventEmitter {
    /** pool은 이것이 참인 연결만 다시 써요. */
    _queryable = true;
    connect(onConnected: () => void): void {
      connected += 1;
      onConnected();
    }
    async query(sql: string): Promise<unknown> {
      if (sql === "begin") return { rows: [] };
      throw new Error("Query read timeout");
    }
    end(): void {}
  }
  const db = connect({ Client: StuckClient as unknown as new () => ClientBase } as PoolConfig);
  for (const _ of [1, 2]) await assert.rejects(db.transaction((db) => db.query("select 1")));
  assert.equal(connected, 2);
});

test("여러 일을 묶어서 하다 연결이 끊겨도 서버는 죽지 않고 그 일만 실패해요", async (t) => {
  t.after(() => mock.restoreAll());
  mock.method(console, "error", () => {});
  const Client = LostClient as unknown as new () => ClientBase;
  const db = connect({ Client } as PoolConfig);
  await assert.rejects(
    db.transaction((db) => db.query("select 1")),
    /^Error: select 1/,
  );
});

test("데이터베이스에 다른 길로 들어온 사람은 아무 줄도 보지 못해요", async (t) => {
  const db = await pretendDatabase();
  t.after(() => db.close());
  await db.query("insert into groups (name, key_hash) values ('우리끼리', 'example')");
  await db.query("create role stranger; grant select on all tables in schema public to stranger");
  assert.equal((await db.query("select id from groups")).length, 1);
  await db.query("set role stranger");
  assert.deepEqual(await db.query("select id from groups"), []);
  assert.deepEqual(await db.query("select name from migrations"), []);
});
