import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import type { Message } from "../../src/conversation/parts.ts";
import {
  formatFor,
  jsonIn,
  messagesFor,
  mostTokensFor,
  temperatureFor,
} from "../../src/openrouter/clerk.ts";
import type { Clerk } from "../../src/review/clerk.ts";

/** 사용자가 실험에 허락한 한도예요. */
const BUDGET_USD = 10;
const LAB = new URL("../../data/lab/", import.meta.url);
const CACHE = new URL("cache/", LAB);
const SPEND = new URL("spend.jsonl", LAB);
const TIMEOUT_MS = 90_000;
const MOST_TRIES = 4;
/** 다시 물어도 똑같이 거절해요. */
const HOPELESS = new Set([400, 401, 402, 403, 404]);

interface Server {
  id: string;
  hosts: string[];
  atOnce: number;
}

// 친구는 통화에 쓰는 모델과 서버 그대로예요. 막히면 같은 모델을 돌리는 다른 서버로 가요.
const SERVERS = {
  friend: {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    hosts: ["kt/nvfp4", "fireworks/spot", "deepinfra/fp4"],
    atOnce: 16,
  },
  learner: {
    id: "google/gemma-4-31b-it",
    hosts: ["kt/nvfp4", "coreweave/fp4", "modelrun/fp4"],
    atOnce: 16,
  },
} satisfies Record<string, Server>;

export type Role = keyof typeof SERVERS;

export interface Request {
  role: Role;
  messages: Message[];
  temperature?: number;
  maxTokens?: number;
  /** 같은 질문을 여러 번 물을 때 몇 번째인지예요. 다르면 저장해 둔 답을 쓰지 않아요. */
  sample?: number;
  /** 어느 실험에서 썼는지예요. 쓴 돈을 나눠 볼 때 봐요. */
  what?: string;
}

/** OpenRouter가 돌려준 답 그대로예요. */
export interface Answer {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  data?: { embedding: number[] }[];
  usage?: { cost?: number; prompt_tokens?: number; completion_tokens?: number };
  error?: unknown;
}

interface Sent {
  answer: Answer;
  ms: number;
}

export interface Reply {
  text: string;
  usd: number;
  inputTokens: number;
  outputTokens: number;
  ms: number;
}

const gates = new Map<Role, Gate>();

/** 모델에 물어봐요. 같은 질문은 저장해 둔 답을 돌려주고, 한도를 넘기 전에 멈춰요. */
export async function ask(request: Request): Promise<Reply> {
  const { role, messages, temperature = 0.7, maxTokens = 400, sample = 0, what = "" } = request;
  const body = { messages, temperature, max_tokens: maxTokens };
  const { answer, ms } = await pass(role, body, { sample, what });
  return {
    text: answer.choices?.[0]?.message?.content ?? "",
    usd: answer.usage?.cost ?? 0,
    inputTokens: answer.usage?.prompt_tokens ?? 0,
    outputTokens: answer.usage?.completion_tokens ?? 0,
    ms,
  };
}

/** 실제 통화를 정리할 때와 똑같이 묻되, 저장해 둔 답과 한도를 같이 써요. */
export function labClerk({ what, sample = 0 }: { what: string; sample?: number }): Clerk {
  return {
    async fill(form) {
      let problem: unknown;
      for (let attempt = 0; attempt < MOST_TRIES; attempt += 1) {
        const { answer } = await pass(
          "friend",
          {
            messages: messagesFor(form),
            max_tokens: mostTokensFor(attempt),
            temperature: temperatureFor(attempt),
            response_format: formatFor(form.shape),
          },
          { sample: sample * MOST_TRIES + attempt, what },
        );
        try {
          return form.shape.parse(jsonIn(answer.choices?.[0]?.message?.content ?? ""));
        } catch (error) {
          problem = error;
        }
      }
      throw new Error("모양에 맞는 답을 받지 못했어요.", { cause: problem });
    },
  };
}

/** 모델과 서버만 정해 주고 나머지 요청은 그대로 전해요. */
export async function pass(
  role: Role,
  request: object,
  { sample = 0, what = "" } = {},
): Promise<Sent> {
  const server: Server = SERVERS[role];
  const body = {
    ...request,
    model: server.id,
    reasoning: { enabled: false },
    usage: { include: true },
    provider: { order: server.hosts, only: server.hosts, data_collection: "deny", zdr: true },
  };
  const gate = gates.get(role) ?? new Gate(server.atOnce);
  gates.set(role, gate);
  return once("chat/completions", body, sample, what, (work) => gate.pass(work));
}

/** 글의 뜻을 숫자로 바꿔요. 엔진들이 비슷한 기억을 찾을 때 써요. */
export async function embed(input: string[], what = ""): Promise<number[][]> {
  const body = {
    model: "baai/bge-m3",
    input,
    provider: { data_collection: "deny", zdr: true },
  };
  const { answer } = await once("embeddings", body, 0, what, (work) => work());
  return answer.data?.map(({ embedding }) => embedding) ?? [];
}

async function once(
  path: string,
  body: object,
  sample: number,
  what: string,
  inLine: (work: () => Promise<Sent>) => Promise<Sent>,
): Promise<Sent> {
  const key = createHash("sha256")
    .update(JSON.stringify([body, sample]))
    .digest("hex");
  const saved = new URL(`${key}.json`, CACHE);
  try {
    return JSON.parse(await readFile(saved, "utf8"));
  } catch {
    // 처음 묻는 질문이에요.
  }
  const result = await inLine(() => send(path, body));
  await mkdir(CACHE, { recursive: true });
  await writeFile(saved, JSON.stringify(result));
  const { cost = 0, prompt_tokens: input, completion_tokens: output } = result.answer.usage ?? {};
  const line = { at: new Date().toISOString(), what, path, usd: cost, input, output };
  await appendFile(SPEND, `${JSON.stringify(line)}\n`);
  return result;
}

export async function spentUsd(what?: string): Promise<number> {
  const log = await readFile(SPEND, "utf8").catch(() => "");
  return log
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((line) => what === undefined || line.what === what)
    .reduce((sum, line) => sum + line.usd, 0);
}

async function send(path: string, body: object): Promise<Sent> {
  const spent = await spentUsd();
  if (spent >= BUDGET_USD) throw new Error(`실험 한도 ${BUDGET_USD}달러를 다 썼어요.`);
  let problem = "";
  for (let attempt = 0; attempt < MOST_TRIES; attempt += 1) {
    if (attempt > 0) await sleep(400 * 2 ** attempt * (0.7 + Math.random() * 0.6));
    const startedAt = performance.now();
    try {
      const response = await fetch(`https://openrouter.ai/api/v1/${path}`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const answer = (await response.json()) as Answer;
      const [choice] = answer.choices ?? [];
      // 쓰다가 연결이 끊긴 답도 200으로 와요.
      const isWhole = choice?.message && choice.finish_reason !== "error";
      if (response.ok && (isWhole || answer.data)) {
        return { answer, ms: Math.round(performance.now() - startedAt) };
      }
      problem = `${response.status} ${JSON.stringify(answer.error ?? choice ?? answer).slice(0, 300)}`;
      if (HOPELESS.has(response.status)) break;
    } catch (error) {
      problem = String(error);
    }
  }
  throw new Error(`모델이 답하지 않았어요. ${problem}`);
}

/** 한꺼번에 너무 많이 묻지 않게 줄을 세워요. */
class Gate {
  private readonly atOnce: number;
  private readonly waiting: (() => void)[] = [];
  private inside = 0;

  constructor(atOnce: number) {
    this.atOnce = atOnce;
  }

  async pass<Result>(work: () => Promise<Result>): Promise<Result> {
    if (this.inside >= this.atOnce) await new Promise<void>((go) => this.waiting.push(go));
    this.inside += 1;
    try {
      return await work();
    } finally {
      this.inside -= 1;
      this.waiting.shift()?.();
    }
  }
}
