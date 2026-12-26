// 엔진 하나에 이야기를 차례로 들려주고, 질문마다 친구에게 보여 줄 글을 받아 저장해요.
//
//   node --env-file=.env experiments/03-memory/proxy.ts &
//   node --env-file=.env experiments/03-memory/run.ts hindsight 10 12      이야기 10번부터 12개
import { mkdir, writeFile } from "node:fs/promises";
import { mock } from "node:test";
import { spentUsd } from "../lab/model.ts";
import { callsOf } from "./calls.ts";
import { type Engine, startedAt } from "./engine.ts";
import { Hindsight } from "./engines/hindsight.ts";
import { Honcho } from "./engines/honcho.ts";
import { Nothing, Ours, Perfect, Whole } from "./engines/plain.ts";
import { Turns } from "./engines/turns.ts";
import { type Story, story } from "./stories.ts";

export const RESULTS = new URL("../../data/lab/memory/", import.meta.url);

/** 질문 하나에 엔진이 내준 글이에요. */
export interface Handed {
  story: string;
  question: number;
  way: "all" | "find";
  text: string;
  ms: number;
}

const LIBRARIES = new URL("engines/libraries/", import.meta.url);
const ENGINES: Record<string, () => Engine | Promise<Engine>> = {
  nothing: () => new Nothing(),
  perfect: () => new Perfect(),
  whole: () => new Whole(),
  ours: () => new Ours(),
  turns: () => new Turns(),
  hindsight: () => new Hindsight(),
  honcho: () => new Honcho(),
  mem0: async () => new (await import(`${LIBRARIES}mem0.ts`)).Mem0(),
  mastra: async () => new (await import(`${LIBRARIES}mastra.ts`)).Mastra(),
};

if (import.meta.main) {
  const [name = "", first = "0", count = "1"] = process.argv.slice(2);
  const engine = await ENGINES[name]?.();
  if (!engine) throw new Error(`엔진은 ${Object.keys(ENGINES).join(", ")} 가운데 하나예요.`);
  const stories = Array.from({ length: Number(count) }, (_, index) => story(+first + index));
  const calls = await Promise.all(stories.map(callsOf));
  const what = `03 ${name}`;
  const before = await spentUsd(what);
  const keepMs: number[] = [];

  // 어떤 엔진은 늘 오늘 날짜로만 기억해서, 통화한 날로 시계를 돌려놓고 들려줘요. 이야기마다 통화한 날이 같아요.
  mock.timers.enable({ apis: ["Date"] });
  for (const [nth, { date }] of (stories[0]?.calls ?? []).entries()) {
    mock.timers.setTime(startedAt({ date }).getTime() + 10 * 60_000);
    await Promise.all(
      stories.map(async (one, index) => {
        const call = calls[index]?.[nth];
        if (!call) return;
        const from = performance.now();
        await engine.keep(one, call);
        keepMs.push(performance.now() - from);
      }),
    );
    console.log(`${name}: ${nth + 1}번째 통화까지 기억했어요.`);
  }
  const askedOn = stories[0]?.askedOn ?? "";
  mock.timers.setTime(startedAt({ date: askedOn }).getTime());

  const handed: Handed[] = [];
  for (const one of stories) handed.push(...(await askAll(engine, one)));
  mock.timers.reset();
  await engine.close?.();
  const summary = {
    engine: name,
    calls: keepMs.length,
    keepMs: keepMs.map(Math.round),
    usd: (await spentUsd(what)) - before,
    handed,
  };
  await mkdir(RESULTS, { recursive: true });
  await writeFile(new URL(`${name}-${first}-${count}.json`, RESULTS), JSON.stringify(summary));
  const middle = keepMs.toSorted((a, b) => a - b)[Math.floor(keepMs.length / 2)] ?? 0;
  console.log(
    `${name}: 통화 ${keepMs.length}통, 한 통에 ${Math.round(middle)}ms와 ${(summary.usd / keepMs.length).toFixed(4)}달러`,
  );
  process.exit(0);
}

/** 찾는 데 걸리는 시간이 서로 섞이지 않게 하나씩 물어요. */
async function askAll(engine: Engine, one: Story): Promise<Handed[]> {
  const handed: Handed[] = [];
  for (const [index, question] of one.questions.entries()) {
    for (const way of ["all", "find"] as const) {
      const from = performance.now();
      const text = await engine[way]?.(one, question);
      const ms = performance.now() - from;
      if (text !== undefined) handed.push({ story: one.id, question: index, way, text, ms });
    }
  }
  return handed;
}
