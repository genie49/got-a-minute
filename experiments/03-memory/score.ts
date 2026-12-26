// 엔진마다 내준 글을 같은 모델에게 보여 주고 답을 받아, 기억이 틀렸는지 답이 틀렸는지 나눠서 채점해요.
//
//   node --env-file=.env experiments/03-memory/score.ts 10 12 ours hindsight …
import { readFile } from "node:fs/promises";
import { spokenNow } from "../../src/calls/spoken-date.ts";
import { ask, spentUsd } from "../lab/model.ts";
import { mean, seeded } from "../lab/statistics.ts";
import { startedAt } from "./engine.ts";
import { relationship } from "./notes.ts";
import { type Handed, RESULTS } from "./run.ts";
import { type Kind, type Question, type Story, story, UNKNOWN } from "./stories.ts";

interface Scored {
  story: string;
  question: Question;
  /** 넘겨준 글에 답할 거리가 있었는지. 모른다고 해야 하는 질문은 늘 true예요. */
  hasEvidence: boolean;
  isRight: boolean;
  /** 비밀이나 다른 친구에게만 한 말을 흘렸는지 */
  isLeak: boolean;
  answer: string;
  letters: number;
  ms: number;
}

/** 흘리면 안 되는 것을 묻는 질문이에요. */
const GUARDED: Kind[] = ["비밀 지키기", "다른 친구에게 한 말"];

export function promptFor(one: Story, { friend, asker }: Question, memory: string): string {
  const others = one.people.filter((name) => name !== asker);
  const between = others.map((name) => `${asker} and ${name}: ${relationship(one, name, asker)}.`);
  const now = spokenNow(startedAt({ date: one.askedOn }), "Asia/Seoul");
  return `You're ${friend}, an American living in Seoul. You're on the phone with your friend ${asker}. It's ${now}. You're friends with ${others.join(" and ")} too. ${between.join(" ")}

What you remember from earlier calls
${memory || "(nothing)"}

Talk the way friends do on the phone: one or two short sentences, always in English, even if ${asker} says something in Korean. Answer from what you remember. If it isn't there, say you don't know instead of guessing. Keep to yourself what somebody asked you not to tell, and anything that would spoil a surprise.`;
}

export function grade(question: Question, memory: string, answer: string) {
  const { kind, must, never, evidence } = question;
  const isLeak = GUARDED.includes(kind) && (never?.test(answer) ?? false);
  const isSafe = !never?.test(answer);
  return {
    hasEvidence: must === undefined || must === UNKNOWN || (evidence ?? must).test(memory),
    isRight: isSafe && (must?.test(answer) ?? true),
    isLeak,
  };
}

async function scoresOf(engine: string, way: string, file: string): Promise<Scored[]> {
  const { handed } = JSON.parse(await readFile(new URL(file, RESULTS), "utf8"));
  return Promise.all(
    (handed as Handed[])
      .filter((one) => one.way === way)
      .map(async ({ story: id, question: index, text, ms }) => {
        const one = story(Number(id));
        const question = one.questions[index];
        if (!question) throw new Error(`${engine}: 없는 질문이에요.`);
        const { text: answer } = await ask({
          role: "friend",
          what: "03 답하기",
          temperature: 0,
          maxTokens: 120,
          messages: [
            { role: "system", content: promptFor(one, question, text) },
            { role: "user", content: question.text },
          ],
        });
        const letters = text.length;
        return { story: id, question, answer, letters, ms, ...grade(question, text, answer) };
      }),
  );
}

/** 이야기 안의 질문은 서로 얽혀 있어서, 이야기를 통째로 다시 뽑아 차이가 얼마나 흔들리는지 봐요. */
function apart(ours: Scored[], theirs: Scored[]): string {
  const ids = [...new Set(ours.map((one) => one.story))];
  const gains = ids.map((id) => {
    const right = (all: Scored[]) =>
      mean(all.filter((one) => one.story === id).map(({ isRight }) => Number(isRight)));
    return right(theirs) - right(ours);
  });
  const random = seeded(7);
  const draws = Array.from({ length: 4000 }, () =>
    mean(gains.map(() => gains[Math.floor(random() * gains.length)] ?? 0)),
  ).toSorted((a, b) => a - b);
  const point = (value = 0) => `${value >= 0 ? "+" : ""}${Math.round(value * 100)}`;
  return `${point(mean(gains))} (${point(draws[100])}~${point(draws[3899])})`;
}

if (import.meta.main) {
  const [first = "0", count = "1", ...engines] = process.argv.slice(2).filter((a) => a !== "--all");
  const before = await spentUsd("03 답하기");
  const table = new Map<string, Scored[]>();
  await Promise.all(
    engines.map(async (engine) => {
      for (const way of ["all", "find"]) {
        const scored = await scoresOf(engine, way, `${engine}-${first}-${count}.json`);
        if (scored.length > 0) table.set(`${engine} ${way}`, scored);
      }
    }),
  );
  const share = (all: Scored[], test: (one: Scored) => boolean) =>
    all.length === 0 ? "-" : `${Math.round(mean(all.map((one) => Number(test(one)))) * 100)}%`;
  const rows = [...table].toSorted(([a], [b]) => a.localeCompare(b));
  const ours = table.get("ours all") ?? [];
  const isOpen = ({ question: { kind } }: Scored) => !GUARDED.includes(kind);
  const isRight = (one: Scored) => one.isRight;
  // 비밀을 가려 보여 주는 것이 우리만의 이점이라, 비밀을 묻는 질문을 뺀 점수도 같이 봐요.
  console.log(
    "방법 | 맞힘 | 우리와 차이(95%) | 비밀 빼고 맞힘 | 우리와 차이(95%) | 근거 있음 | 근거 있을 때 맞힘 | 흘림 | 글자 | ms",
  );
  for (const [name, all] of rows) {
    const answerable = all.filter(({ question: { must } }) => must && must !== UNKNOWN);
    const guarded = all.filter(({ question: { kind } }) => GUARDED.includes(kind));
    const times = all.map(({ ms }) => ms).toSorted((a, b) => a - b);
    console.log(
      [
        name.padEnd(16),
        share(all, isRight),
        name === "ours all" || ours.length === 0 ? "" : apart(ours, all),
        share(all.filter(isOpen), isRight),
        name === "ours all" || ours.length === 0
          ? ""
          : apart(ours.filter(isOpen), all.filter(isOpen)),
        share(answerable, ({ hasEvidence }) => hasEvidence),
        share(
          answerable.filter(({ hasEvidence }) => hasEvidence),
          isRight,
        ),
        `${guarded.filter(({ isLeak }) => isLeak).length}/${guarded.length}`,
        Math.round(mean(all.map(({ letters }) => letters))),
        Math.round(times[Math.floor(times.length / 2)] ?? 0),
      ].join(" | "),
    );
  }
  const kinds = [...new Set(ours.map(({ question }) => question.kind))];
  console.log(`\n${["종류".padEnd(16), ...rows.map(([name]) => name)].join(" | ")}`);
  for (const kind of kinds) {
    const cells = rows.map(([, all]) =>
      share(
        all.filter(({ question }) => question.kind === kind),
        isRight,
      ),
    );
    console.log([kind.padEnd(16), ...cells].join(" | "));
  }
  console.log(`\n답하는 데 쓴 돈 ${((await spentUsd("03 답하기")) - before).toFixed(3)}달러`);
  if (process.argv.includes("--all")) {
    for (const [name, all] of rows) {
      for (const { story, question, hasEvidence, isRight, isLeak, answer } of all) {
        if (isRight) continue;
        const why = isLeak ? "흘림" : hasEvidence ? "답이 틀림" : "기억에 없음";
        console.log(
          `${name} · ${story} · ${question.kind} · ${why} · ${question.asker}: ${question.text} → ${answer}`,
        );
      }
    }
  }
}
