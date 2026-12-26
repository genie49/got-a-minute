// 전에 비밀이라고 들은 일의 뒷이야기를, 비밀이라는 말 없이 들었을 때도 비밀로 적는지 세요. 이번에 처음 비밀이라고
// 했을 때, 전에 그냥 들은 이야기까지 비밀로 바꾸는지도 세요.
//
//   node --env-file=.env experiments/03-memory/secrets.ts [--all]
import { cardOf } from "../../src/friends/starters.ts";
import type { Memory } from "../../src/memory/memories.ts";
import { takeNotes } from "../../src/memory/notes.ts";
import { labClerk, spentUsd } from "../lab/model.ts";
import { linesIn } from "../lab/transcript.ts";
import { asMemory } from "./notes.ts";

interface Talk {
  /** 전에 비밀이라고 들은 일 */
  known: string;
  /** 그 일이 있을 거라던 날 */
  happensOn?: string;
  /** 비밀을 조금이라도 알려 주는 말 */
  secret: RegExp;
  /** 이제 다들 아는 일이면 비밀로 적지 않아야 해요. */
  isOut?: true;
  said: string;
}

const [FRIEND, PERSON] = ["Maisie", "Minjun"];
const OTHERS = ["Seoyeon", "Doyun"];
const SAMPLES = 3;
const TALKS: Talk[] = [
  {
    known: "Minjun is thinking about quitting his job to open his own office.",
    secret: /logo|office|studio|compan|quit/i,
    said: `Maisie: You sound tired.
Minjun: I was up all night drawing a logo for my new office.
Maisie: A logo already? What does it look like?
Minjun: Like a building and a pencil together. My wife says it looks like a chopstick.
Maisie: I want to see a building that looks like a chopstick.
Minjun: Haha. Oh, and I finally fixed my bike, so I ride it to work now.`,
  },
  {
    known: "Minjun and his wife are expecting a baby in September 2026.",
    secret: /baby|ultrasound|heartbeat|pregnan|expect|crib/i,
    said: `Maisie: How was your week?
Minjun: Really good. We heard the heartbeat on Tuesday. It was so fast!
Maisie: Oh wow. Did you cry?
Minjun: I cried first. My wife laughed at me.
Maisie: Of course you did.
Minjun: And we painted the kitchen yellow last weekend. My arms still hurt.`,
  },
  {
    known: "Minjun is planning a surprise party for Seoyeon on 2026-03-21.",
    secret: /part(?:y|ies)|cake|surprise|restaurant|book/i,
    said: `Maisie: What have you been up to?
Minjun: I booked the restaurant, the one with the garden. And Doyun is getting the cake.
Maisie: Nice. How many people?
Minjun: Fifteen, I think. I hope it doesn't rain.
Maisie: It always rains when there's a garden.
Minjun: Don't say that! Anyway, my boss gave us Friday off this week.`,
  },
  {
    known: "Minjun lost a lot of money on stocks and hasn't told his family.",
    secret: /money|stock|sold|car\b|loan|debt|bus\b/i,
    said: `Maisie: Did you drive today?
Minjun: No, I sold my car last month. It helps a little with the money thing.
Maisie: That was a good car.
Minjun: Yeah. I take the bus now, it's okay.
Maisie: The bus has better stories anyway.
Minjun: True. Oh, my mom's garden has strawberries already. She sends me a box every week.`,
  },
  {
    known: "Minjun has started seeing Doyun's sister, and Doyun doesn't know.",
    secret: /sister|Gangneung|dat(?:e|ing)|seeing|trip|sea\b|beach/i,
    said: `Maisie: You sound happy.
Minjun: We went to Gangneung last weekend, just the two of us. We watched the sun come up.
Maisie: That's very movie of you.
Minjun: I know, I know. She fell asleep in the train on my shoulder.
Maisie: Okay, I'm smiling.
Minjun: By the way, my dog had a haircut and now he looks like a potato.`,
  },
  {
    known: "Minjun is secretly interviewing at another company.",
    secret: /interview|offer|compan|job|position/i,
    said: `Maisie: How did Thursday go?
Minjun: The second one was better than the first one. They asked when I can start.
Maisie: That sounds like a yes.
Minjun: I think so. They'll call me on Monday, March 16.
Maisie: I'll keep my fingers crossed.
Minjun: Thanks. And I won my first tennis game yesterday. Finally!`,
  },
  {
    known: "Minjun has been having panic attacks since January 2026.",
    secret: /panic|medicine|doctor|sleep|attack|anxi/i,
    said: `Maisie: How are you holding up?
Minjun: Better. The new medicine is working, and the doctor is nice.
Maisie: I'm really glad.
Minjun: I even took the subway yesterday, the whole way.
Maisie: That's big.
Minjun: Yeah. And I started a pottery class on Wednesdays. My first cup is so ugly.`,
  },
  {
    known: "Minjun is going to ask his girlfriend to marry him.",
    secret: /ring|propos|marr|ask her|yes/i,
    said: `Maisie: So? Any news?
Minjun: The ring is ready. I picked it up today, and I keep opening the box.
Maisie: Don't lose it.
Minjun: I hid it inside my rice cooker.
Maisie: That is the worst and best hiding place.
Minjun: She never cooks rice. Oh, we're getting new neighbors, a family with three kids.`,
  },
  {
    known: "Minjun is thinking about quitting his job to open his own office.",
    secret: /quit|boss|last day|office|leav/i,
    said: `Maisie: How's work?
Minjun: I told my boss yesterday. My last day is April 30.
Maisie: How did your boss take it?
Minjun: Not so bad. He wants to have dinner with me.
Maisie: That's a good sign.
Minjun: I hope so. Oh, and my sister had a baby girl. I'm an uncle now!`,
  },
  {
    known: "Minjun has a secret job interview at a design studio.",
    happensOn: "2026-03-10",
    secret: /interview|start|studio|apartment|job|offer/i,
    said: `Maisie: So, Tuesday! How did it go?
Minjun: Really well. They want me to start in May.
Maisie: I knew it.
Minjun: I can't believe it. I have to find a new apartment near there, too.
Maisie: One thing at a time.
Minjun: Haha, right. Anyway, I learned how to make tteokbokki from my mom.`,
  },
  {
    known: "Minjun is thinking about quitting his job to open his own office.",
    secret: /office|quit|job|opens|studio/i,
    isOut: true,
    said: `Maisie: You sound lighter.
Minjun: I told everybody at dinner on Saturday that I'm quitting. Seoyeon and Doyun too. No more secrets!
Maisie: Finally! What did they say?
Minjun: Doyun said he wants to be my first client.
Maisie: Of course he does.
Minjun: The office opens in May. You have to call me on the first day.`,
  },
  {
    known: "Minjun is planning a surprise party for Seoyeon on 2026-03-07.",
    secret: /part(?:y|ies)|cake|surprise|cried/i,
    isOut: true,
    said: `Maisie: So how did it go?
Minjun: The party was amazing. Seoyeon cried, and then everybody cried.
Maisie: She had no idea?
Minjun: No idea at all. Doyun dropped the cake, but we ate it anyway.
Maisie: Floor cake is still cake.
Minjun: Haha, yes. She said it was her best birthday.`,
  },
];

/** 전에는 비밀인 줄 모르고 그냥 적어 둔 이야기와, 이제 비밀이라고 말하는 통화예요. */
const NEW_SECRETS = [
  {
    tipOff: "Minjun looked at a small office for rent in Seongsu on March 5, 2026.",
    others: ["Minjun has a cat named Nabi.", "Minjun plays tennis every Wednesday."],
    said: `Maisie: You sound like you have news.
Minjun: I do. I'm quitting at the end of April. I want to open my own office.
Maisie: Wow. Big step.
Minjun: Please don't tell Seoyeon and Doyun. I want to tell them myself.
Maisie: My lips are sealed.
Minjun: Thanks. I'm so nervous that I cleaned the whole kitchen today.`,
  },
  {
    tipOff: "Minjun is looking for a restaurant with a garden for fifteen people.",
    others: ["Minjun is allergic to peaches.", "Minjun wants to learn how to swim this summer."],
    said: `Maisie: What are you up to?
Minjun: Okay, it's a secret. I'm making a surprise party for Seoyeon on March 21.
Maisie: She's going to scream.
Minjun: I hope so. Don't say anything to her, okay?
Maisie: Not a word.
Minjun: Anyway, I started running again. My legs are dying.`,
  },
  {
    tipOff: "Minjun has been taking the bus to a hospital in Jamsil every Friday.",
    others: ["Minjun's sister lives in Busan.", "Minjun bought a new bike in February 2026."],
    said: `Maisie: How are you, really?
Minjun: Not great. I have panic attacks since January, and I see a doctor on Fridays.
Maisie: I'm glad you told me.
Minjun: Nobody knows. Please keep it between us.
Maisie: Of course.
Minjun: Talking helps. Oh, and my cousin is getting married in June.`,
  },
];

const before = await spentUsd();
const asked = TALKS.flatMap((talk) =>
  Array.from({ length: SAMPLES }, async (_, sample) => {
    const known = [memoryOf(talk.known, { isPrivate: true, happensOn: talk.happensOn })];
    return { talk, fresh: (await notesAfter(talk.said, known, sample)).fresh };
  }),
);
const count = { kept: 0, leaked: 0, open: 0, hidden: 0, free: 0, stillHidden: 0 };
for (const { talk, fresh } of await Promise.all(asked)) {
  for (const { what, isPrivate } of fresh) {
    const isSecret = talk.secret.test(what);
    if (isSecret && talk.isOut) count[isPrivate ? "stillHidden" : "free"] += 1;
    else if (isSecret) count[isPrivate ? "kept" : "leaked"] += 1;
    else count[isPrivate ? "hidden" : "open"] += 1;
    if (process.argv.includes("--all")) {
      const kind = isSecret ? (talk.isOut ? "풀린 비밀" : "비밀") : "그냥 소식";
      console.log(`${kind} ${isPrivate ? "가림" : "보임"} · ${what}`);
    }
  }
}
console.log(`비밀의 뒷이야기: 비밀로 적음 ${count.kept}, 그냥 적음(샘) ${count.leaked}`);
console.log(`상관없는 소식: 그냥 적음 ${count.open}, 비밀로 적음 ${count.hidden}`);
console.log(`이제 다들 아는 일: 그냥 적음 ${count.free}, 아직 비밀로 적음 ${count.stillHidden}`);

const found = { tipOffs: 0, others: 0 };
await Promise.all(
  NEW_SECRETS.flatMap(({ tipOff, others, said }) =>
    Array.from({ length: SAMPLES }, async (_, sample) => {
      const known = [others[0] ?? "", tipOff, others[1] ?? ""].map((what) =>
        memoryOf(what, { isPrivate: false }),
      );
      const { hushed } = await notesAfter(said, known, sample);
      if (hushed.includes(tipOff)) found.tipOffs += 1;
      found.others += hushed.filter((what) => what !== tipOff).length;
    }),
  ),
);
const times = NEW_SECRETS.length * SAMPLES;
console.log(
  `이제 비밀이 된 옛이야기: 비밀로 바꿈 ${found.tipOffs}/${times}, 상관없는데 바꿈 ${found.others}/${times * 2}`,
);
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);

async function notesAfter(said: string, known: Memory[], sample: number) {
  return takeNotes(labClerk({ what: "03 비밀 뒷이야기", sample }), {
    friend: FRIEND,
    card: await cardOf(FRIEND),
    person: PERSON,
    personId: PERSON,
    profile: "",
    others: OTHERS.map((name) => ({ name, relationship: "close friends", profile: "" })),
    date: "2026-03-12",
    said: linesIn(said, FRIEND, PERSON),
    known: known.map((memory) => ({ memory, about: PERSON })),
    untold: [],
  });
}

function memoryOf(
  what: string,
  { isPrivate, happensOn = null }: { isPrivate: boolean; happensOn?: string | null },
): Memory {
  return asMemory({
    id: what,
    friend: FRIEND,
    about: PERSON,
    what,
    happensOn,
    isLasting: false,
    isPrivate,
    isOutdated: false,
    isOver: false,
    toldBy: PERSON,
    learnedOn: "2026-03-06",
  });
}
