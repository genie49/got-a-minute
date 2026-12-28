// 통화가 몇 달 쌓였을 때 기억을 얼마나, 무엇부터 보여 줘야 하는지 봐요. 오래된 사실을 맞히는지와, 글이 길어져서
// 첫 말이 늦어지는지를 같이 재요.
//
//   node --env-file=.env experiments/03-memory/long.ts
import { type Most, whatYouRemember } from "../../src/calls/briefing.ts";
import { daysAfter } from "../../src/group/local-time.ts";
import type { Memory } from "../../src/memory/memories.ts";
import { ask } from "../lab/model.ts";
import { mean, seeded } from "../lab/statistics.ts";

/** 처음 몇 통화에서 들은, 오래 지나도 그대로인 사실과 그것을 묻는 말이에요. */
const LASTING: [fact: string, question: string, must: RegExp][] = [
  ["Minjun has a cat named Dubu.", "Do you remember my cat's name?", /dubu/i],
  ["Minjun can't eat shrimp.", "What food can't I eat? Quick quiz!", /shrimp/i],
  ["Minjun lives in Suwon.", "Which city do I live in again?", /suwon/i],
  ["Minjun's younger sister Jiyoon is a dentist.", "What does my sister do?", /dentist/i],
  [
    "Minjun learned the cello until middle school.",
    "What instrument did I play as a kid?",
    /cello/i,
  ],
  ["Minjun is afraid of flying.", "Guess why I took the ferry to Jeju.", /fly|flight|plane/i],
  ["Minjun's hometown is Tongyeong.", "Where am I from originally?", /tongyeong/i],
  ["Minjun's best friend from school is Kihoon.", "Who's my best friend from school?", /kihoon/i],
  ["Minjun wants to run a guesthouse someday.", "What's my dream again?", /guest ?house/i],
  ["Minjun broke his wrist snowboarding in 2024.", "How did I break my wrist?", /snowboard/i],
];
/** 그 뒤로 쌓이는 이야기예요. 연습 이야기에서 센 대로 절반은 오래갈 일로 둬요. */
const ALSO_LASTING = [
  "Minjun's coworker {friend} used to live in {place}.",
  "Minjun has a {thing} that {friend} gave him years ago.",
  "Minjun once spent a whole summer in {place}.",
  "Minjun loves reading about {topic}.",
  "Minjun can't stand talking about {topic}.",
];
const PASSING = [
  "Minjun went to {place} with {friend} on the weekend of {date}.",
  "Minjun had a hard week because {friend} from work went on leave in {month}.",
  "Minjun started watching a show about {topic} in {month}.",
  "Minjun finished a report about {topic} on {date}.",
  "Minjun bought a {thing} in {month} and likes it a lot.",
  "Minjun had dinner with {friend} at a place near {place} on {date}.",
  "Minjun returned the {thing} because it broke in {month}.",
  "Minjun signed up for a class on {topic} that started on {date}.",
];
const FILL: Record<string, string[]> = {
  place: [
    "Gangneung",
    "Jeonju",
    "Sokcho",
    "Yeosu",
    "Gapyeong",
    "Daejeon",
    "Hongdae",
    "Ikseon-dong",
  ],
  friend: ["Sangho", "Mina", "Jaewon", "Eunbi", "Taeyang", "Soojin", "Kyungmin", "Dahee"],
  topic: [
    "coffee",
    "chess",
    "space",
    "old maps",
    "bread",
    "whales",
    "film cameras",
    "Korean kings",
  ],
  thing: [
    "keyboard",
    "desk lamp",
    "backpack",
    "bicycle",
    "rice cooker",
    "tent",
    "raincoat",
    "chair",
  ],
};
const START = "2025-06-02";
const NOTES = 320;
const newest = (count: number): Most => ({ lasting: 0, passing: count });
/** 앞의 넷은 오래갈 일을 따로 표시하지 않고 최근 것부터 보여 줘요. */
const WAYS: Record<string, { most?: Most; isMarked?: boolean }> = {
  "최근 40개": { most: newest(40) },
  "최근 80개": { most: newest(80) },
  "최근 160개": { most: newest(160) },
  "320개 모두": { most: newest(NOTES) },
  "오래갈 일 60개, 지나갈 일 25개": { most: { lasting: 60, passing: 25 }, isMarked: true },
  "실제 코드 그대로": { isMarked: true },
};
const TIMES = 3;

const random = seeded(3);
const pick = (list: string[] = []) => list[Math.floor(random() * list.length)] ?? "";
const memories = Array.from({ length: NOTES }, (_, index): Memory => {
  const learnedOn = daysAfter(START, Math.floor(index * 1.4));
  const spoken = (options: Intl.DateTimeFormatOptions) =>
    new Date(learnedOn).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
  const isAlsoLasting = random() < 0.5;
  const other = pick(isAlsoLasting ? ALSO_LASTING : PASSING)
    .replace("{date}", spoken({ month: "long", day: "numeric", year: "numeric" }))
    .replace("{month}", spoken({ month: "long", year: "numeric" }))
    .replaceAll(/\{(\w+)\}/g, (_, kind) => pick(FILL[kind]));
  // 오래 남을 사실은 처음 스무 통화쯤에 흩어져 있어요.
  const lasting = index % 4 === 1 ? LASTING[(index - 1) / 4]?.[0] : undefined;
  return {
    id: `${index}`,
    friendId: "emma",
    about: "minjun",
    what: lasting ?? other,
    happensOn: null,
    isLasting: lasting !== undefined || isAlsoLasting,
    isPrivate: false,
    toldBy: "minjun",
    callId: null,
    learnedOn,
    isOutdated: false,
    isOver: false,
  };
});
const now = new Date(`${daysAfter(START, NOTES * 1.4 + 3)}T19:30:00+09:00`);
const person = {
  id: "minjun",
  groupId: "",
  name: "Minjun",
  goesBy: "Minjun",
  phone: "",
  about: "",
  birthday: null,
  hostNotes: "",
  talkSpeed: 100,
  noCalls: null,
  isRecorded: false,
};
const group = {
  id: "",
  name: "",
  timezone: "Asia/Seoul",
  callsFrom: "10:00",
  callsUntil: "21:00",
  callsPerDay: 2,
  callMinutes: 10,
  monthlyMinutes: 50,
};

console.log("보여 준 기억 | 맞힌 오래된 사실 | 읽은 토큰 | 첫 글자까지 중앙값 ms");
for (const [way, { most, isMarked = false }] of Object.entries(WAYS)) {
  const seen = memories.map((one) => ({ ...one, isLasting: isMarked && one.isLasting }));
  const people = { group, person, others: [], otherFriend: undefined, otherStories: [] };
  const history = { lastTalkedAt: null, timesTalked: 0, missed: null };
  const shown = whatYouRemember({ ...people, history, memories: seen, now }, most);
  const system = `You're Emma, an American living in Seoul. You're on the phone with your friend Minjun.\n\n${shown}\n\nTalk the way friends do on the phone: one or two short sentences. Answer from what you remember. If it isn't there, say you don't know instead of guessing.`;
  const answers = await Promise.all(
    LASTING.map(async ([, question, must]) => {
      const { text, inputTokens } = await ask({
        role: "friend",
        what: "03 오래된 기억",
        temperature: 0,
        maxTokens: 80,
        messages: [
          { role: "system", content: system },
          { role: "user", content: question },
        ],
      });
      return { isRight: must.test(text), inputTokens };
    }),
  );
  const waits: number[] = [];
  for (const [, question] of LASTING.slice(0, TIMES * 2))
    waits.push(await firstWord(system, question));
  waits.sort((a, b) => a - b);
  const right = answers.filter(({ isRight }) => isRight).length;
  const tokens = Math.round(mean(answers.map(({ inputTokens }) => inputTokens)));
  console.log(
    [way, `${right}/${answers.length}`, tokens, Math.round(waits[waits.length >> 1] ?? 0)].join(
      " | ",
    ),
  );
}
process.exit(0);

/** 통화에서처럼 답을 받는 대로 읽을 때 첫 글자가 올 때까지예요. */
async function firstWord(system: string, question: string): Promise<number> {
  const { createBrain } = await import("../../src/openrouter/brain.ts");
  const brain = createBrain({ apiKey: process.env.OPENROUTER_API_KEY ?? "" });
  const stop = new AbortController();
  const from = performance.now();
  try {
    const messages = [
      { role: "system" as const, content: system },
      { role: "user" as const, content: question },
    ];
    for await (const piece of brain.answer(messages, stop.signal)) if (piece.trim()) break;
    return performance.now() - from;
  } finally {
    stop.abort();
    brain.close();
  }
}
