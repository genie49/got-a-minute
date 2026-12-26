// 통화한 글에서 기본 목록의 표현을 제대로 찾는지 세요. 모델에게 묻지 않아서 돈이 들지 않아요.
//
//   node experiments/08-finding-expressions/count.ts                   지어낸 문장으로 재요
//   node experiments/08-finding-expressions/count.ts --all             틀린 문장도 보여 줘요
//   node experiments/08-finding-expressions/count.ts --learners 2      학습자가 한 말에서 표현마다 두 개씩 보여 줘요
//   node experiments/08-finding-expressions/count.ts --list 옛목록.tsv  다른 목록의 규칙으로 재요
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { findIn } from "../../src/learning/expressions.ts";
import { interviews } from "../02-speaking-level/interviews.ts";
import { seeded } from "../lab/statistics.ts";

const { values: options } = parseArgs({
  options: {
    all: { type: "boolean" },
    learners: { type: "string" },
    list: { type: "string", default: "src/learning/expressions.tsv" },
  },
});

const rowsOf = async (path: string | URL) =>
  (await readFile(path, "utf8"))
    .trimEnd()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"));
const list = (await rowsOf(options.list)).map(([say = "", pattern = ""]) => ({ say, pattern }));

if (options.learners === undefined) await countSentences();
else await countLearners(Number(options.learners));

/** 표현을 쓴 문장과, 낱말은 닮았지만 다른 뜻인 문장이에요. 규칙을 고친 사람이 아니라 검토한 에이전트가 지었어요. */
async function countSentences(): Promise<void> {
  const tally = { uses: 0, missed: 0, lookalikes: 0, wrong: 0 };
  for (const [say, uses, sentence = ""] of await rowsOf(
    new URL("sentences.tsv", import.meta.url),
  )) {
    const one = list.find((expression) => expression.say === say);
    if (!one) throw new Error(`목록에 없는 표현이에요: ${say}`);
    const found = findIn(one, sentence);
    const isUse = uses === "yes";
    tally[isUse ? "uses" : "lookalikes"] += 1;
    if (Boolean(found) === isUse) continue;
    tally[isUse ? "missed" : "wrong"] += 1;
    if (options.all) console.log(`${isUse ? "놓침" : "잘못 찾음"} [${say}] ${sentence}`);
  }
  console.log(`쓴 문장 ${tally.uses}개 가운데 놓친 것 ${tally.missed}개`);
  console.log(`닮은 문장 ${tally.lookalikes}개 가운데 잘못 찾은 것 ${tally.wrong}개`);
}

/** 학습자가 정말 그 표현을 썼는지는 사람이 읽고 세야 해서, 앞뒤 말과 함께 보여 줘요. */
async function countLearners(most: number): Promise<void> {
  const turns = (await interviews()).flatMap(({ tidied }) => tidied);
  const random = seeded(8);
  let total = 0;
  for (const one of list) {
    const hits = turns.flatMap((text) => {
      const found = findIn(one, text);
      if (!found) return [];
      const at = text.replaceAll("’", "'").indexOf(found);
      const [before, after] = [text.slice(Math.max(0, at - 45), at), text.slice(at + found.length)];
      return [`${before}«${found}»${after.slice(0, 45)}`];
    });
    total += hits.length;
    if (hits.length === 0) continue;
    console.log(`${hits.length}번 ${one.say}`);
    const shuffled = hits
      .map((hit) => ({ hit, at: random() }))
      .toSorted((a, b) => a.at - b.at)
      .slice(0, most);
    for (const { hit } of shuffled) console.log(`    ${hit}`);
  }
  console.log(`말한 차례 ${turns.length}번에서 ${total}번 찾았어요.`);
}
