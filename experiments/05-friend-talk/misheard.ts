// 받아쓰기가 틀리거나 영어를 한글로 적었을 때, 그럴 수 있다고 알려 주면 친구가 더 잘 알아듣는지 봐요.
// 두 문구 모두 나아지지 않아서, 지금 친구에게는 알려 주지 않아요.
//
//   node --env-file=.env experiments/05-friend-talk/misheard.ts
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules } from "../../src/conversation/signs.ts";
import { LEARNERS } from "./people.ts";
import { Scene } from "./scene.ts";
import { labBrain } from "./simulate.ts";

const FIRST_HINT = `- Some of your friend's words may reach you wrong, and English sometimes comes in Korean letters, like "위 쿠던트 미트" for "we couldn't meet." Go with what they most likely said. If you really can't tell, just ask.`;
const SECOND_HINT = `- The line garbles a word now and then. When a word makes no sense where it is, your friend said one that sounds like it: "I'm so beet today" is "I'm so beat." Answer what they meant, and don't mention the odd word. Only ask when you have no idea.`;

interface Line {
  /** 친구가 앞에서 한 말 */
  asked: string;
  /** 받아쓰기가 친구에게 넘긴 글 */
  heard: string;
  /** 정말로 한 말 */
  meant: string;
}

const IN_KOREAN_LETTERS: Line[] = [
  {
    asked: "How was your weekend?",
    heard: "위 쿠던트 미트 비코즈 오브 더 레인.",
    meant: "We couldn't meet because of the rain.",
  },
  {
    asked: "You sound out of breath.",
    heard: "아이 저스트 피니시드 러닝.",
    meant: "I just finished running.",
  },
  { asked: "Where are you right now?", heard: "홈.", meant: "Home." },
  { asked: "So what's new?", heard: "하우 두 유 세이 이직?", meant: "How do you say 이직?" },
];
const SOUNDS_ALIKE: Line[] = [
  {
    asked: "What'd you have for lunch?",
    heard: "I ate two nice balls.",
    meant: "I ate two rice balls.",
  },
  { asked: "When's your meeting?", heard: "It starts at free.", meant: "It starts at three." },
  {
    asked: "Did you talk to your boss?",
    heard: "He was very ankle, so I couldn't.",
    meant: "He was very angry, so I couldn't.",
  },
  {
    asked: "What are you doing tonight?",
    heard: "I will meet my old friend and drink some bear.",
    meant: "I will meet my old friend and drink some beer.",
  },
];
const BEAT = {
  asked: "You sound tired.",
  heard: "Yeah, I'm so beet today.",
  meant: "Yeah, I'm so beat today.",
};
/** 둘째 문구가 예로 든 말이 beat라서 다른 말로 바꿨어요. */
const TIRED = {
  asked: "You sound tired.",
  heard: "Yeah, I'm so tied today.",
  meant: "Yeah, I'm so tired today.",
};
const BOTH = {
  asked: "What did the doctor say?",
  heard: "He said I need to loose my 목, it's too tight.",
  meant: "He said I need to loosen my neck, it's too tight.",
};
/** 이상해 보여도 정말 그렇게 한 말이에요. */
const REALLY_SAID: Line[] = [
  {
    asked: "How was the zoo?",
    heard: "I saw a bear eat a watermelon.",
    meant: "I saw a bear eat a watermelon.",
  },
  { asked: "What's going on?", heard: "I ate a beet salad.", meant: "I ate a beet salad." },
];
const TIMES = 2;

const scene = await Scene.open();
const [learner] = LEARNERS;
if (!learner) throw new Error("통화할 사람이 없어요.");
const expressions = await scene.fitting(learner, 8);
const briefing = await scene.briefing("Emma", learner, { expressions });
await scene.close();

await listen([...IN_KOREAN_LETTERS, ...SOUNDS_ALIKE, BEAT, BOTH], {
  "안 알림": "",
  "첫 문구": `\n${FIRST_HINT}`,
});
await listen([...SOUNDS_ALIKE, TIRED, ...REALLY_SAID], { "둘째 문구": `\n${SECOND_HINT}` });
process.exit(0);

async function listen(lines: Line[], hints: Record<string, string>): Promise<void> {
  for (const line of lines) {
    console.log(`\n"${line.heard}" (${line.meant})`);
    for (const [name, hint] of Object.entries(hints)) {
      const samples = Array.from({ length: TIMES }, (_, sample) => reply(line, sample, hint));
      for (const said of await Promise.all(samples)) console.log(`  ${name}  ${said}`);
    }
  }
}

async function reply({ asked, heard }: Line, sample: number, hint: string): Promise<string> {
  const cues = {
    friend: "Emma",
    others: [],
    phrases: expressions,
    enoughWords: 13,
    minutesLeft: () => 9,
  };
  const messages: Message[] = [
    { role: "system", content: [briefing, callRules(true) + hint].join("\n\n") },
    { role: "user", content: "[They just picked up the phone.]\nHello?" },
    { role: "assistant", content: `Hey, it's me. ${asked}` },
    { role: "user", content: heard },
  ];
  let text = "";
  const answer = prompted(labBrain(sample, "05 잘못 적힌 말"), cues).answer(
    messages,
    new AbortController().signal,
  );
  for await (const piece of answer) text += piece;
  return text.trim();
}
