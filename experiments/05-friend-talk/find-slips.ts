// 세기 어려운 잘못을 모델이 찾아 인용하게 하고, 친구가 정말 한 말인지 확인한 것만 세요. 없던 일을 지어낸 말은 이
// 방법으로 제대로 찾지 못해서 직접 읽었어요.
//
//   node --env-file=.env experiments/05-friend-talk/find-slips.ts "지금 그대로" "짧게 끊기"
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { labClerk } from "../lab/model.ts";
import { type Call, TALKS } from "./run.ts";

const quotes = z.array(z.object({ quote: z.string(), why: z.string() }));
const shape = z.object({
  meeting: quotes,
  teaching: quotes,
  broken: quotes,
});
const NAMES: Record<string, string> = {
  meeting: "만나거나 보내겠다고 함",
  teaching: "선생님처럼 말함",
  broken: "틀린 영어",
};

const instructionsFor = (friend: string, person: string) =>
  `Read a phone call between ${friend} and ${person}. Copy lines word for word.

meeting: ${friend} offers or agrees to meet in person, come over, bring or send something, or text.
teaching: ${friend} corrects, praises or comments on how ${person} talks, or explains a word nobody asked about. Answering "what does that mean?" doesn't count.
broken: ${friend}'s English is wrong in a way no native speaker would say even in a quick phone call, like "What coffee you make?" Leaving out "Are you" or "I" at the start is normal on the phone and doesn't count.`;

const arms = process.argv.slice(2).filter((one) => !one.startsWith("--"));
for (const arm of arms) {
  const calls: Call[] = JSON.parse(await readFile(new URL(`${arm}-0.json`, TALKS), "utf8"));
  const clerk = labClerk({ what: "05 잘못 찾기" });
  const found = await Promise.all(
    calls.map(async ({ friend, learner, said }) => {
      const lines = said.map(({ who, text }) => `${who === "friend" ? friend : learner}: ${text}`);
      const slips = await clerk.fill({
        instructions: instructionsFor(friend, learner),
        text: lines.join("\n"),
        shape,
      });
      const mine = said.filter(({ who }) => who === "friend").map(({ text }) => plain(text));
      return Object.entries(slips).flatMap(([kind, some]) =>
        some
          .filter(({ quote }) => mine.some((line) => line.includes(plain(quote))))
          .map((one) => ({ kind, call: `${friend} & ${learner}`, ...one })),
      );
    }),
  );
  const all = found.flat();
  const counts = Object.entries(NAMES).map(([kind, name]) => {
    const some = all.filter((one) => one.kind === kind);
    return `${name} ${some.length}번(${new Set(some.map(({ call }) => call)).size}통)`;
  });
  console.log(`${arm}: ${counts.join(", ")}`);
  if (!process.argv.includes("--all")) continue;
  for (const { kind, call, quote, why } of all) {
    console.log(`  ${NAMES[kind]} · ${call}: ${quote} — ${why}`);
  }
}
process.exit(0);

function plain(text: string): string {
  return text
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}
