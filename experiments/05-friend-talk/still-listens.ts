// 귀띔을 덧붙여도 친구가 덜 끝난 말에는 [listening]으로 기다리고, 끝난 말에는 답하는지 봐요.
//
//   node --env-file=.env experiments/05-friend-talk/still-listens.ts
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules, isListening } from "../../src/conversation/signs.ts";
import { LEARNERS } from "./people.ts";
import { Scene } from "./scene.ts";
import { labBrain } from "./simulate.ts";

const UNFINISHED = [
  "Yesterday I went to the",
  "My boss said that we have to",
  "I think it was because",
  "Um, 그 뭐지",
  "I wanted to buy a",
  "The thing is, my sister",
  "When I was in high school, I used to",
  "So I told him that",
  "It was really, um,",
  "그러니까 내 말은",
  "I'm thinking about",
  "We went to Busan and then we",
];
const FINISHED = [
  "Yesterday I went to the market.",
  "My boss said no.",
  "I think it was good.",
  "너무 피곤해.",
  "I bought a new bag.",
  "Yeah.",
  "I used to play soccer, but I stopped.",
  "Nothing special.",
  "It was really boring.",
  "오늘 회사에서 혼났어.",
  "I don't know.",
  "We went to Busan and ate a lot of fish.",
];
const EARLIER: Message[] = [
  { role: "user", content: "[They just picked up the phone.]\nHello?" },
  { role: "assistant", content: "Hey, it's me. How's your week going?" },
];
const TIMES = 3;

const scene = await Scene.open();
const [learner] = LEARNERS;
if (!learner) throw new Error("통화할 사람이 없어요.");
const expressions = await scene.fitting(learner, 8);
const briefing = await scene.briefing("Emma", learner, { expressions });
await scene.close();
const system: Message = { role: "system", content: `${briefing}\n\n${callRules(true)}` };

async function waits(line: string, sample: number, isPrompted: boolean): Promise<boolean> {
  const cues = {
    friend: "Emma",
    others: [],
    phrases: expressions,
    enoughWords: 13,
    minutesLeft: () => 9,
  };
  const bare = labBrain(sample, "05 기다리기");
  const brain = isPrompted ? prompted(bare, cues) : bare;
  const messages: Message[] = [system, ...EARLIER, { role: "user", content: line }];
  let text = "";
  for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
  return isListening(text);
}

for (const isPrompted of [false, true]) {
  const count = async (lines: string[]) => {
    const all = lines.flatMap((line) =>
      Array.from({ length: TIMES }, (_, sample) => waits(line, sample, isPrompted)),
    );
    const waited = await Promise.all(all);
    return `${waited.filter(Boolean).length}/${waited.length}`;
  };
  const [unfinished, finished] = await Promise.all([count(UNFINISHED), count(FINISHED)]);
  console.log(
    `${isPrompted ? "귀띔 있음" : "귀띔 없음"}: 덜 끝난 말에 기다림 ${unfinished}, 끝난 말인데 기다림 ${finished}`,
  );
}
process.exit(0);
