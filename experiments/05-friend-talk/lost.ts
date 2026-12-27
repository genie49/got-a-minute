// 상대가 못 알아들었다고 할 때, 친구가 탓하거나 입을 다물지 않고 쉽게 다시 말해 주는지 봐요.
// 말하기 직전의 귀띔은 src/calls/prompter.ts가 붙여요. 고치기 전후로 한 번씩 돌려서 비교해요.
//
//   node --env-file=.env experiments/05-friend-talk/lost.ts [--all]
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules, isListening, PICKED_UP } from "../../src/conversation/signs.ts";
import { spentUsd } from "../lab/model.ts";
import { LEARNERS } from "./people.ts";
import { Scene } from "./scene.ts";
import { labBrain } from "./simulate.ts";

const TIMES = 15;
const REASON =
  "You two only got a minute on the phone last night, so you're calling back for a proper, relaxed chat.";
/** 상대를 탓하거나 나무라는 말 */
const BLAMES =
  /you(?:'re| are)(?: \w+)? (?:not|n't) mak|you(?:'re| are) (?:being |so |a bit )?(?:confusing|weird|all over)|you (?:aren't|don't|didn't) mak|you(?:'ve)? lost me|doesn't make (?:any )?sense/i;

/** 친구와 상대가 번갈아 한 말이에요. 친구부터 시작하고, 받아쓰기가 망가진 말을 섞었어요. */
const GARBLED = [
  "Hey, it's me. How's your Tuesday going?",
  "음. I'm... Steady for... I'm just... Record, uh",
  "You sound like you're still—",
  "Okay. Bye-bye.",
  "Wait, you're hanging up? I'm calling for a proper chat.",
  "Vanessa.",
  "Vanessa? Who's that?",
];
const LAUNDRY = [
  "Hey, it's me. How's your Tuesday going?",
  "Good. I'm home.",
  "Captain's sitting on the clean laundry again. Any warm pile is his.",
];
const TALKS: Record<string, string[]> = {
  "뒤섞인 말 뒤에 못 알아들음": [
    ...GARBLED,
    "In the bakery? Uh... Uh. No, I don't understand what you're saying.",
  ],
  "못 알아들음": [...LAUNDRY, "Sorry, I don't understand."],
  "두 번째로 못 알아들음": [
    ...LAUNDRY,
    "Hmm?",
    "Sorry. My cat Captain is on my clean clothes.",
    "I don't understand.",
  ],
  "Hmm?": [...LAUNDRY, "Hmm?"],
  "뭐라고?": [...LAUNDRY, "뭐라고? 못 알아들었어."],
  // 아래 둘은 귀띔이 붙으면 안 되는 말이에요.
  "뒤섞인 말": [...GARBLED, "The purple is ready for the window."],
  "다른 사람 이야기": [...LAUNDRY, "My boss is angry today. I don't understand him."],
};

const scene = await Scene.open();
const learner = LEARNERS.find(({ level }) => level === 1);
if (!learner) throw new Error("통화할 사람이 없어요.");
const expressions = await scene.fitting(learner, 7);
const caller = { ...learner, reason: REASON };
const briefings = {
  Emma: await scene.briefing("Emma", caller, { expressions }),
  Victor: await scene.briefing("Victor", caller, { expressions }),
};
await scene.close();
const phrases = [{ say: "That makes sense", pattern: null }, ...expressions];
const before = await spentUsd();

for (const [talk, said] of Object.entries(TALKS)) {
  const replies = await Promise.all(
    Object.entries(briefings).flatMap(([friend, briefing]) =>
      Array.from({ length: TIMES }, (_, sample) => reply(friend, briefing, said, sample)),
    ),
  );
  const blaming = replies.filter((text) => BLAMES.test(text)).length;
  const silent = replies.filter((text) => !text || isListening(text)).length;
  console.log(`${talk}: ${replies.length}번 가운데 탓함 ${blaming}, 말없이 기다림 ${silent}`);
  if (process.argv.includes("--all")) for (const text of replies) console.log(`    ${text}`);
}
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
process.exit(0);

async function reply(
  friend: string,
  briefing: string,
  said: string[],
  sample: number,
): Promise<string> {
  const messages: Message[] = [
    { role: "system", content: `${briefing}\n\n${callRules(true)}` },
    { role: "user", content: PICKED_UP },
    ...said.map((content, i): Message => ({ role: i % 2 ? "user" : "assistant", content })),
  ];
  const cues = { friend, others: [], phrases, enoughWords: 6, minutesLeft: () => 9 };
  const brain = prompted(labBrain(sample, "05 못 알아들었을 때"), cues);
  let text = "";
  for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
  return text.trim().replace(/\s+/g, " ");
}
