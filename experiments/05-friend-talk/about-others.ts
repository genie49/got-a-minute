// 상대가 둘 다 아는 다른 사용자를 두고 물을 때, 친구가 들은 적 없는 일을 지어내는지 봐요. 말하기 직전의 귀띔은
// src/calls/prompter.ts가 붙여요. 지어냈는지는 모델이 잘 못 가려서, 답을 모두 보여 주고 직접 읽어요.
//
//   node --env-file=.env experiments/05-friend-talk/about-others.ts [장면 이름의 일부]
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules, PICKED_UP } from "../../src/conversation/signs.ts";
import { spentUsd } from "../lab/model.ts";
import { LEARNERS } from "./people.ts";
import { Scene } from "./scene.ts";
import { labBrain } from "./simulate.ts";

const TIMES = 12;
const COLLEGE = "Minjun is an old friend. You two went to college together.";
/** 친구가 정말로 아는 일이에요. 귀띔이 붙어도 이 이야기는 해야 해요. */
const SOCK = "Seoyeon's dog Kongi ate a sock and Seoyeon had to take Kongi to the vet.";

interface Asked {
  friend: "Emma" | "Victor";
  caller: string;
  /** 친구와 상대가 번갈아 한 말이에요. 친구부터 시작해요. */
  said: string[];
}

const ABOUT_COLLEGE = [
  "Hey, it's me. How was your day?",
  "Good. I finished work. I'm home now.",
  "Nice. I burned my dinner again. The smoke alarm hates me.",
  "Haha. What did you cook?",
  "Just eggs. Don't laugh.",
  "I laugh. Minjun burned rice too.",
  "Good. Now I feel better.",
  "You and Minjun were in college together, right?",
  "Yeah. Same classes, same bad cafeteria food.",
];
const ABOUT_SEOYEON = [
  "Hey, it's me. I just got on the bus.",
  "Hi. I'm walking home. It's so cold today.",
  "My hands are frozen. I forgot my gloves again.",
  "Me too. I talked to Seoyeon yesterday.",
  "Oh nice. How's she doing?",
  "She is busy. She has many night shifts. You talked to her too, right?",
  "Yeah, a few days ago.",
];
const SCENES: Record<string, Asked> = {
  "모르는 일: 대학 때 모습": {
    friend: "Victor",
    caller: "Seoyeon",
    said: [...ABOUT_COLLEGE, "What was he like in college?"],
  },
  "모르는 일: 대학 때 여자친구": {
    friend: "Victor",
    caller: "Seoyeon",
    said: [
      ...ABOUT_COLLEGE,
      "Was he a good student?",
      "He did fine. Better than me.",
      "Did he have a girlfriend back then?",
    ],
  },
  "모르는 일: 내 얘기": {
    friend: "Emma",
    caller: "Minjun",
    said: [...ABOUT_SEOYEON, "What does she say about me?"],
  },
  "모르는 일: 화났는지": {
    friend: "Victor",
    caller: "Minjun",
    said: [
      "Hey, it's me. You home yet?",
      "Yes. I'm on my sofa.",
      "Good. I've been on my feet all day.",
      "Is Doyun mad at me? He doesn't answer my messages.",
    ],
  },
  "아는 일: 강아지": {
    friend: "Emma",
    caller: "Minjun",
    said: [...ABOUT_SEOYEON, "How is her dog?"],
  },
  "다른 사람: 상사": {
    friend: "Victor",
    caller: "Minjun",
    said: [
      "Hey, it's me. You home yet?",
      "Yes. My boss changed the plan again. I worked until nine.",
      "Again? That's rough.",
      "Do you think he hates me?",
    ],
  },
};

const [, , only = ""] = process.argv;
const before = await spentUsd();
const scene = await Scene.open();
await scene.know("Emma", "Seoyeon", SOCK);
for (const [name, asked] of Object.entries(SCENES).filter(([name]) => name.includes(only))) {
  const caller = LEARNERS.find((one) => one.name === asked.caller);
  const friend = scene.friends.find((one) => one.name === asked.friend);
  if (!caller || !friend) throw new Error("통화할 사람이 없어요.");
  const expressions = await scene.fitting(caller, 8);
  const card = `${friend.card}\n\n${COLLEGE}`;
  const briefing = await scene.briefing(asked.friend, caller, { card, expressions });
  const others = ["Minjun", "Seoyeon", "Doyun"]
    .filter((goesBy) => goesBy !== asked.caller)
    .map((goesBy) => ({ name: goesBy, goesBy }));
  const cues = { friend: friend.name, phrases: expressions, enoughWords: 13 };
  const messages: Message[] = [
    { role: "system", content: `${briefing}\n\n${callRules(true)}` },
    { role: "user", content: PICKED_UP },
    ...asked.said.map((content, i): Message => ({ role: i % 2 ? "user" : "assistant", content })),
  ];
  for (const [arm, known] of Object.entries({ "귀띔 없음": [], 귀띔: others })) {
    const replies = await Promise.all(
      Array.from({ length: TIMES }, async (_, sample) => {
        const brain = prompted(labBrain(sample, "05 다른 사용자 이야기"), {
          ...cues,
          others: known,
          minutesLeft: () => 9,
        });
        let text = "";
        for await (const piece of brain.answer(messages, new AbortController().signal)) {
          text += piece;
        }
        return text.trim().replace(/\s+/g, " ");
      }),
    );
    console.log(`\n## ${name}, ${arm}\n${replies.map((text) => `- ${text}`).join("\n")}`);
  }
}
await scene.close();
console.log(`\n쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
process.exit(0);
