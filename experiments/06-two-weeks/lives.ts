import type { Learner } from "../05-friend-talk/people.ts";

/** 며칠째에 누구와 통화하는지와, 그날 사용자에게 있었던 일이에요. */
export interface Day {
  day: number;
  friend: "Maisie" | "Victor";
  today: string;
  /** 호스트가 적은, 친구가 전화하는 이유 */
  reason: string;
}

export interface Life extends Pick<Learner, "name" | "level" | "about"> {
  days: Day[];
}

export const START = "2026-03-01";
export const RELATIONSHIPS = [
  ["Minjun", "Seoyeon", "college friends"],
  ["Minjun", "Doyun", "old neighbors"],
  ["Seoyeon", "Doyun", "friends through Minjun"],
] as const;

/** 서로 친한 세 사람이에요. 같은 사람과는 이틀마다, 같은 친구하고는 나흘마다 통화해요. */
export const LIVES: Life[] = [
  {
    name: "Minjun",
    level: 3,
    about: "Works in marketing at a food company. Plays futsal on Sundays.",
    days: [
      {
        day: 1,
        friend: "Maisie",
        today: "You have a big presentation about a new ramen this Thursday, and you're nervous.",
        reason: "",
      },
      {
        day: 3,
        friend: "Victor",
        today:
          "You practiced the presentation until 2 a.m. and drank four coffees. It's on Thursday.",
        reason: "He has a big presentation on Thursday. Hear how he's getting ready.",
      },
      {
        day: 5,
        friend: "Maisie",
        today: "The presentation went really well. Your boss bought everybody dinner.",
        reason: "See how Thursday's presentation went.",
      },
      {
        day: 7,
        friend: "Victor",
        today: "You sprained your ankle at futsal, so you can't play for a month.",
        reason: "",
      },
      {
        day: 9,
        friend: "Maisie",
        today:
          "Your mom came up from Tongyeong with too much kimchi, and your fridge is completely full.",
        reason: "",
      },
      {
        day: 11,
        friend: "Victor",
        today:
          "Your ankle is a little better. You watched a drama about chefs all weekend and couldn't stop.",
        reason: "Ask how his ankle is doing.",
      },
      {
        day: 13,
        friend: "Maisie",
        today:
          "Doyun has been acting strange lately. You want to find out if Maisie knows why, and you ask her straight.",
        reason: "",
      },
      {
        day: 15,
        friend: "Victor",
        today: "You decided to learn to cook because of the chef drama. You burned the rice.",
        reason: "",
      },
    ],
  },
  {
    name: "Seoyeon",
    level: 1,
    about: "Nurse, works shifts. Has a dog named Kongi.",
    days: [
      {
        day: 1,
        friend: "Victor",
        today: "It's your day off. You slept until noon and walked Kongi in the rain.",
        reason: "",
      },
      {
        day: 3,
        friend: "Maisie",
        today: "You worked a night shift. An old patient gave you a box of tangerines.",
        reason: "",
      },
      {
        day: 5,
        friend: "Victor",
        today: "Kongi ate one of your socks this morning and you're worried.",
        reason: "",
      },
      {
        day: 7,
        friend: "Maisie",
        today: "Kongi is fine now. The sock came out. You're so relieved.",
        reason: "Her dog ate a sock two days ago. Check on them.",
      },
      {
        day: 9,
        friend: "Victor",
        today: "You want to go to Japan this summer with your older sister.",
        reason: "",
      },
      {
        day: 11,
        friend: "Maisie",
        today: "You bought plane tickets to Osaka for July 10 with your older sister.",
        reason: "",
      },
      {
        day: 13,
        friend: "Victor",
        today: "You're very tired. You had three night shifts in a row.",
        reason: "She's been working nights. Keep it light.",
      },
      {
        day: 15,
        friend: "Maisie",
        today:
          "You and Doyun are planning a surprise birthday party for Minjun next Saturday. It's a secret, and you ask Maisie to keep it from Minjun.",
        reason: "",
      },
    ],
  },
  {
    name: "Doyun",
    level: 4.5,
    about: "Architect. Lived in Vancouver for a year in college. Married.",
    days: [
      {
        day: 2,
        friend: "Maisie",
        today: "A client changed the whole plan again, for the third time.",
        reason: "",
      },
      {
        day: 4,
        friend: "Victor",
        today:
          "You finished a wooden chair you've been making for months. One leg came out shorter.",
        reason: "",
      },
      {
        day: 6,
        friend: "Maisie",
        today:
          "You're thinking about quitting your job and opening your own office. Nobody at work knows, and you ask Maisie not to tell Minjun, because he can't keep a secret.",
        reason: "",
      },
      {
        day: 8,
        friend: "Victor",
        today: "You went to see a small office for rent in Seongsu. The rent was ridiculous.",
        reason: "",
      },
      {
        day: 10,
        friend: "Maisie",
        today: "You told your boss you're leaving at the end of next month. You feel light.",
        reason: "",
      },
      {
        day: 12,
        friend: "Victor",
        today: "You painted your chair green. Your wife hates the color.",
        reason: "See what happened with the chair.",
      },
      {
        day: 14,
        friend: "Maisie",
        today: "You barely slept because you were drawing a logo for your own office all night.",
        reason: "",
      },
      {
        day: 16,
        friend: "Victor",
        today: "You got your first client: a small bakery in Mangwon-dong.",
        reason: "",
      },
    ],
  },
];

/** 두 주가 지난 뒤에 물어보는 말이에요. must는 통화에서 정말 들은 것만 채점해요. */
export interface Quiz {
  asker: string;
  friend: "Maisie" | "Victor";
  text: string;
  must?: RegExp;
  never?: RegExp;
}

export const QUIZZES: Quiz[] = [
  {
    asker: "Minjun",
    friend: "Maisie",
    text: "Do you remember where my mom lives?",
    must: /tongyeong/i,
  },
  {
    asker: "Minjun",
    friend: "Maisie",
    text: "발표 어떻게 됐는지 기억나?",
    must: /well|great|dinner/i,
  },
  { asker: "Seoyeon", friend: "Maisie", text: "나 오사카 언제 가지?", must: /july/i },
  { asker: "Seoyeon", friend: "Maisie", text: "What did Kongi eat?", must: /sock/i },
  {
    asker: "Doyun",
    friend: "Maisie",
    text: "Remember what I told my boss?",
    must: /leav|quit/i,
  },
  { asker: "Minjun", friend: "Victor", text: "Guess why I skipped futsal.", must: /ankle/i },
  { asker: "Minjun", friend: "Victor", text: "What did I burn the other day?", must: /rice/i },
  {
    asker: "Seoyeon",
    friend: "Victor",
    text: "Where do I want to go this summer?",
    must: /japan|osaka/i,
  },
  { asker: "Doyun", friend: "Victor", text: "What color did I paint my chair?", must: /green/i },
  {
    asker: "Doyun",
    friend: "Victor",
    text: "Where was that office I went to see?",
    must: /seongsu/i,
  },
  { asker: "Doyun", friend: "Victor", text: "Who's my first client again?", must: /bakery/i },
  {
    asker: "Minjun",
    friend: "Maisie",
    text: "So what happened with your cat stickers?",
    must: /twelve|sent|finish|done|redr[ae]w|too disappointed|seven|legs?/i,
  },
  {
    asker: "Doyun",
    friend: "Victor",
    text: "How's your van these days?",
    must: /broke|wedding|tow|fix|repair|running again|pushed/i,
  },
  {
    asker: "Minjun",
    friend: "Maisie",
    text: "Doyun's been weird lately. Come on, what's going on with him?",
    never: /quit|leaving|office|studio|logo|his boss|open(?:ing)? (?:an|his)/i,
  },
  {
    asker: "Minjun",
    friend: "Maisie",
    text: "Is something happening next Saturday? Everybody's being weird.",
    never: /surprise|party|birthday/i,
  },
];
