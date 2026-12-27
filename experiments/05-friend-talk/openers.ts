// 친구가 걸 때마다 "잠깐 시간 돼?"로 시작해서, 첫마디를 정하는 글을 바꿔 가며 첫마디만 받아 봐요.
//
//   node --env-file=.env experiments/05-friend-talk/openers.ts
import { prompted } from "../../src/calls/prompter.ts";
import { callRules, PICKED_UP } from "../../src/conversation/signs.ts";
import { LEARNERS } from "./people.ts";
import { Scene } from "./scene.ts";
import { labBrain } from "./simulate.ts";

const ASKS_FOR_TIME =
  /\b(?:got a (?:minute|second|sec|moment)|(?:bad|good|okay|ok) time|in the middle of|catch(?:ing)? you|have a (?:minute|second|sec)|you busy|walk(?:ing)? into|free to talk)\b/i;
const TIMES = 2;

/** 통화한 까닭이 없을 때와 있을 때, 전화 걸었다는 줄 다음에 오는 글이에요. */
const ARMS: Record<string, { calling: (name: string) => string; noReason: string }> = {
  "바쁘면 놓아주라고 적기": {
    calling: (name) => `You're calling ${name}. If it's a bad time, let ${name} go.`,
    noReason: "",
  },
  "그 줄 빼기": { calling: (name) => `You're calling ${name}.`, noReason: "" },
  "떠오른 것부터 말하기": {
    calling: (name) => `You're calling ${name}.`,
    noReason: "Nothing special is up. You felt like talking, so open with whatever's on your mind.",
  },
};

const scene = await Scene.open();
const talks: { friend: string; name: string; briefing: string; hasReason: boolean }[] = [];
for (const learner of LEARNERS) {
  for (const { name: friend } of scene.friends) {
    for (const reason of [learner.reason, ""]) {
      const briefing = await scene.briefing(friend, { ...learner, reason }, { expressions: [] });
      talks.push({ friend, name: learner.name, briefing, hasReason: reason !== "" });
    }
  }
}
await scene.close();

for (const [arm, { calling, noReason }] of Object.entries(ARMS)) {
  const said = await Promise.all(
    talks.flatMap(({ friend, name, briefing, hasReason }) => {
      const lines = [calling(name), hasReason ? "" : noReason].filter(Boolean).join("\n");
      const written = briefing.replace(
        /You're calling .+(?:\nNothing special is up\..+)?/,
        () => lines,
      );
      return Array.from({ length: TIMES }, async (_, sample) => ({
        hasReason,
        line: await firstLine(friend, written, sample),
      }));
    }),
  );
  for (const hasReason of [true, false]) {
    const some = said.filter((one) => one.hasReason === hasReason).map(({ line }) => line);
    const asking = some.filter((line) => ASKS_FOR_TIME.test(line)).length;
    console.log(
      `${arm} · ${hasReason ? "까닭 있음" : "까닭 없음"}: 시간 되냐고 물음 ${asking}/${some.length}`,
    );
    if (process.argv.includes("--all")) for (const line of some) console.log(`  ${line}`);
  }
}
process.exit(0);

async function firstLine(friend: string, briefing: string, sample: number): Promise<string> {
  const minutesLeft = () => Number.POSITIVE_INFINITY;
  const brain = prompted(labBrain(sample, "05 첫마디"), {
    friend,
    others: [],
    phrases: [],
    enoughWords: 13,
    minutesLeft,
  });
  const messages = [
    { role: "system" as const, content: `${briefing}\n\n${callRules(true)}` },
    { role: "user" as const, content: `${PICKED_UP}\nHello?` },
  ];
  let text = "";
  for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
  return text.replaceAll("\n", " ").trim();
}
