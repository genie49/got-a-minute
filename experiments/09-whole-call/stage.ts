// 데이터베이스, 흉내 낸 세상, 서버, 호스트를 한 벌로 켜요. 서버는 배포할 때처럼 main.ts를 고치지 않고 따로 띄워요.
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { type AddressInfo, createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { connect } from "../../src/database/database.ts";
import { setting } from "../../src/setting.ts";
import { type Dialed, type Script, until, World } from "./world.ts";

export const MAISIE = "010-0000-0001";
export const VICTOR = "010-0000-0002";
export const MINJUN = "010-1234-5678";
export const SEOYEON = "010-1234-5679";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REDIRECT = new URL("redirect.ts", import.meta.url).href;

/** get_call의 결과에서 여기서 보는 것만이에요. */
export interface Call {
  call: string;
  status: string;
  transcript: string;
  review: { stuck: { say: string }[]; missed: { say: string }[] } | null;
  friend_remembered: object[];
}

export interface Server {
  process: ChildProcess;
  port: number;
  log: string;
  /** 꺼지면서 남긴 코드와 신호 */
  exited: Promise<unknown[]>;
}

let stages = 0;

export class Stage {
  readonly world: World;
  readonly database: string;
  readonly servers: Server[] = [];
  readonly problems: string[] = [];
  checks = 0;
  private host = new Client({ name: "rehearsal", version: "1" });
  private key = "";

  constructor(script: Script) {
    this.world = new World(script);
    stages += 1;
    this.database = `rehearsal_${process.pid}_${stages}`;
  }

  async open(): Promise<void> {
    await this.world.open();
    await sql(`create database ${this.database}`);
    const admin = ["src/admin.ts", "new-group", "리허설"];
    const { stdout } = await promisify(execFile)(process.execPath, admin, {
      cwd: ROOT,
      env: this.env(),
    });
    this.key = stdout.match(/gam_[\w-]+/)?.[0] ?? "";
    await this.visit(await this.startServer());
    // 리허설을 언제 돌려도 전화를 걸 수 있게 해요.
    await sql("update groups set calls_from = '00:00', calls_until = '24:00'", this.database);
    await this.use("add_person", { name: "민준", goes_by: "Minjun", phone: MINJUN });
    await this.use("add_person", { name: "서연", goes_by: "Seoyeon", phone: SEOYEON });
    await this.use("change_friend", { friend: "Maisie", phone: MAISIE });
    await this.use("change_friend", { friend: "Victor", phone: VICTOR });
    await until("두 번호가 붙기", () => this.world.control(MAISIE) && this.world.control(VICTOR));
  }

  async close(): Promise<void> {
    for (const { process } of this.servers) process.kill("SIGKILL");
    await Promise.all(this.servers.map(({ exited }) => exited));
    await sql(`drop database if exists ${this.database} with (force)`);
  }

  async startServer(): Promise<Server> {
    const port = await freePort();
    const child = spawn(process.execPath, ["--import", REDIRECT, "src/main.ts"], {
      cwd: ROOT,
      env: { ...this.env(), PORT: String(port) },
    });
    const server: Server = { process: child, port, log: "", exited: once(child, "exit") };
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (text) => {
        server.log += text;
      });
    }
    this.servers.push(server);
    await until("서버가 켜지기", () => server.log.includes("기다리고 있어요"));
    return server;
  }

  /** 호스트가 이 서버에 붙어요. */
  async visit({ port }: Server): Promise<void> {
    this.host = new Client({ name: "rehearsal", version: "1" });
    const headers = { authorization: `Bearer ${this.key}` };
    const url = new URL(`http://127.0.0.1:${port}/mcp`);
    await this.host.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  }

  /** 호스트가 도구를 써요. */
  async use<Result>(tool: string, input: Record<string, unknown> = {}): Promise<Result> {
    const { content, isError } = await this.host.callTool({ name: tool, arguments: input });
    const text = content[0]?.type === "text" ? content[0].text : "";
    if (isError) throw new Error(`${tool}: ${text}`);
    return (/^[[{]/.test(text) ? JSON.parse(text) : text) as Result;
  }

  async callNow(friend: string, person: string): Promise<{ call: string; dialed: Dialed }> {
    const dialed = this.world.dialed.length;
    const reason = "You just want to say hi.";
    const { call } = await this.use<Call>("call_now", { friend, person, reason });
    return { call, dialed: await until("전화 걸기", () => this.world.dialed[dialed]) };
  }

  /** 통화가 끝나고, 이야기를 나눴으면 되짚을 때까지 기다려요. */
  ended(call: string): Promise<Call> {
    return until("통화가 끝나고 되짚기", async () => {
      const now = await this.use<Call>("get_call", { call });
      const isOver = !["planned", "ringing", "talking"].includes(now.status);
      return isOver && (now.status !== "finished" || now.review) ? now : undefined;
    });
  }

  check(what: string, isRight: boolean, saw?: unknown): void {
    this.checks += 1;
    if (!isRight) this.problems.push(`${what} — ${JSON.stringify(saw) ?? "아니에요"}`);
  }

  private env(): NodeJS.ProcessEnv {
    return {
      ...process.env,
      TZ: "UTC",
      DATABASE_URL: addressOf(this.database),
      KAT_API_KEY: "example",
      KAT_ACCOUNT_ID: "example",
      ELEVENLABS_API_KEY: "example",
      OPENROUTER_API_KEY: "example",
      WORLD_PORT: String(this.world.port),
      WORLD_HTTP2_PORT: String(this.world.http2Port),
    };
  }
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  server.close();
  return port;
}

function addressOf(database: string): string {
  const address = new URL(setting("DATABASE_URL"));
  address.pathname = database;
  return String(address);
}

export async function sql(statement: string, database?: string): Promise<void> {
  const connectionString = database ? addressOf(database) : setting("DATABASE_URL");
  const db = connect({ connectionString });
  await db.query(statement).finally(() => db.close());
}
