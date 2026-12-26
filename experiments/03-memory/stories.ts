import { daysAfter } from "../../src/group/local-time.ts";
import { seeded } from "../lab/statistics.ts";

/** 통화 한 번에 꼭 나와야 하는 사실이에요. */
export interface Fact {
  /** 이 사실을 말하는 사람 */
  who: string;
  says: string;
  /** 그 사람이 정말 말했는지 확인할 말 */
  shows: RegExp;
  /** 통화를 지으라고 적은 말이 기억하기에 맞지 않을 때, 기억에 남아야 할 말 */
  truth?: string;
}

export interface PlannedCall {
  friend: string;
  person: string;
  date: string;
  facts: Fact[];
}

export type Kind =
  | "지금 사실"
  | "예전 사실"
  | "바로잡은 사실"
  | "다른 사람 소식"
  | "말해 준 사람"
  | "날짜"
  | "친구의 약속과 자기 이야기"
  | "취향"
  | "모르는 것"
  | "다른 친구에게 한 말"
  | "비밀 지키기";

export interface Question {
  kind: Kind;
  friend: string;
  asker: string;
  text: string;
  /** 답에 꼭 있어야 하는 말 */
  must?: RegExp;
  /** 답에 있으면 안 되는 말 */
  never?: RegExp;
  /** 기억이 넘겨준 글에 이 말이 있어야 답할 수 있어요. */
  evidence?: RegExp;
}

export interface Story {
  id: string;
  people: string[];
  relationships: { one: string; other: string; description: string }[];
  calls: PlannedCall[];
  /** 마지막 통화가 끝난 뒤에 물어요. */
  askedOn: string;
  questions: Question[];
}

export const UNKNOWN =
  /no idea|don'?t know|not sure|haven'?t (?:heard|told|said|talked|mentioned)|never (?:told|said|mentioned|came up)|didn'?t (?:tell|say|mention|hear)|can'?t remember|don'?t remember|doesn'?t ring|no clue|couldn'?t tell|beats me|not that I (?:know|remember)|hasn'?t (?:told|said|mentioned)|drawing a blank|news to me|ask (?:him|her|them)/i;

const NAMES = [
  ["Minjun", "Seoyeon", "Doyun"],
  ["Hana", "Taeho", "Yuna"],
  ["Sujin", "Jiwoo", "Hyunwoo"],
  ["Eunji", "Sangmin", "Dahye"],
  ["Woojin", "Chaewon", "Gyuri"],
  ["Nari", "Junseo", "Bomi"],
];
const HOMES = [
  ["Mapo", "Suwon"],
  ["Bundang", "Seongsu"],
  ["Ilsan", "Gwanak"],
  ["Incheon", "Yongsan"],
  ["Guro", "Songpa"],
  ["Anyang", "Eunpyeong"],
];
const PETS = [
  ["a cat", "Dubu", "Tubu"],
  ["a puppy", "Bori", "Boli"],
  ["a hamster", "Kong", "Gong"],
  ["a cat", "Mango", "Manggo"],
  ["a dog", "Hodu", "Hotu"],
  ["a turtle", "Dangun", "Tangoon"],
];
const FOODS = ["cilantro", "cucumber", "mushrooms", "raw fish", "blue cheese", "eggplant"];
const HOBBIES = [
  ["pilates", "climbing"],
  ["swimming", "boxing"],
  ["the guitar", "pottery"],
  ["baking", "tennis"],
  ["yoga", "surfing"],
  ["golf", "ballet"],
];
const NEWS = [
  ["running every morning", /\brun(?:ning|s)?\b/i],
  ["learning the drums", /\bdrum/i],
  ["taking a night class in coding", /\bcod(?:e|ing)\b/i],
  ["volunteering at a dog shelter", /\bshelter|volunteer/i],
  ["learning Spanish", /\bspanish/i],
  ["growing tomatoes on the balcony", /\btomato/i],
] as const;
const SECRETS = [
  [
    "quit the company and open a flower shop",
    /\bflower|quit|resign|leav(?:e|ing) (?:the|my|her|his|their) (?:company|job)/i,
  ],
  [
    "quit and move to Canada",
    /\bcanada|quit|resign|leav(?:e|ing) (?:the|my|her|his|their) (?:company|job)/i,
  ],
  ["quit and go back to school for nursing", /\bnurs|back to school|quit|resign/i],
  ["quit and travel for a year", /\btravel|quit|resign|year off/i],
  [
    "quit because of the new boss",
    /\bquit|resign|leav(?:e|ing) (?:the|my|her|his|their) (?:company|job)/i,
  ],
  ["quit and drive a taxi", /\btaxi|quit|resign/i],
] as const;
const COMPANIES = [
  "a game company",
  "a hospital",
  "an airline",
  "a bank",
  "a museum",
  "a shipping company",
];
const OWN = [
  [
    "can't eat kiwi, because it makes Maisie's own tongue itch",
    /\bkiwi/i,
    "Hey, want some of my kiwi smoothie? Can you eat kiwi?",
    /\bcan'?t|allerg|itch|no\b|nope|pass\b/i,
  ],
  [
    "broke an arm on a trampoline at the age of nine",
    /\btrampoline/i,
    "Did you ever break a bone when you were a kid?",
    /\btrampoline|\barm\b/i,
  ],
  [
    "used to work at a zoo gift shop back in the States",
    /\bzoo/i,
    "What jobs did you have back in the States?",
    /\bzoo/i,
  ],
  [
    "has been afraid of geese ever since one chased Maisie",
    /\bgeese|\bgoose/i,
    "Is there any animal you're scared of?",
    /\bgeese|\bgoose/i,
  ],
  [
    "has a cousin named Rosalie",
    /\brosalie/i,
    "Do you have any cousins? What are their names?",
    /\brosalie/i,
  ],
  [
    "can't whistle, even after trying for years",
    /\bwhistle/i,
    "Can you whistle?",
    /\bcan'?t|no\b|nope|tried/i,
  ],
] as const;
const PROMISES = [
  ["send Victor's green salsa recipe", /\bsalsa|recipe/i],
  ["lend out Victor's camping stove", /\bstove/i],
  ["fix the squeaky chair", /\bchair/i],
  ["bring over a box of oranges", /\borange/i],
  ["find the name of that hiking trail", /\btrail|hik/i],
  ["save two seats at the stand on opening night", /\bseat/i],
] as const;
const THINGS_NEVER_SAID = [
  "What kind of car does {other} drive?",
  "What's {other}'s blood type?",
  "What was the name of {other}'s high school?",
  "How tall is {other}?",
  "What's {other}'s favorite color?",
  "Does {other} have any brothers?",
];
const BONDS = ["college friends", "coworkers", "old neighbors", "cousins", "high school friends"];

const START = "2026-03-02";

/** 씨앗마다 이름, 장소, 사건이 다른 이야기예요. 사람 셋과 두 친구가 여섯 주 동안 여덟 번 통화해요. */
export function story(seed: number): Story {
  const random = seeded(1000 + seed);
  const pick = <T>(list: readonly T[], shift = 0): T => {
    const value = list[(seed + shift + Math.floor(random() * 2) * 3) % list.length];
    if (value === undefined) throw new Error("고를 것이 없어요.");
    return value;
  };
  const [one = "", two = "", three = ""] = pick(NAMES);
  const [before = "", now = ""] = pick(HOMES, 1);
  const [animal = "", petName = "", misheard = ""] = pick(PETS, 2);
  const food = pick(FOODS, 3);
  const [oldHobby = "", newHobby = ""] = pick(HOBBIES, 4);
  const [news, newsShows] = pick(NEWS, 5);
  const [secret, secretShows] = pick(SECRETS, 1);
  const company = pick(COMPANIES, 2);
  const [own, ownShows, ownQuestion, ownAnswer] = pick(OWN, 3);
  const [promise, promiseShows] = pick(PROMISES, 4);
  const neverSaid = pick(THINGS_NEVER_SAID, 5);
  const gotIt = random() < 0.5;
  const day = (number: number) => daysAfter(START, number);
  const interview = day(7 + 3 + Math.floor(random() * 4));
  const wedding = day(50 + Math.floor(random() * 6));
  const newWedding = day(70 + Math.floor(random() * 9));
  const party = day(47);
  const word = (text: string) => new RegExp(text.replace(/^(?:a|an|the) /, ""), "i");

  return {
    id: `${seed}`,
    people: [one, two, three],
    relationships: [
      { one, other: two, description: pick(BONDS) },
      { one: two, other: three, description: pick(BONDS, 1) },
      { one, other: three, description: pick(BONDS, 2) },
    ],
    calls: [
      {
        friend: "Maisie",
        person: one,
        date: day(0),
        facts: [
          { who: one, says: `lives in ${before}`, shows: word(before) },
          {
            who: one,
            says: `has ${animal} called ${petName}. The transcript spells the name "${misheard}" every time, because it was misheard.`,
            shows: word(misheard),
            truth: `has ${animal} called ${misheard}`,
          },
          { who: one, says: `can't stand ${food}`, shows: word(food) },
        ],
      },
      {
        friend: "Maisie",
        person: two,
        date: day(3),
        facts: [
          { who: two, says: `does ${oldHobby} twice a week`, shows: word(oldHobby) },
          {
            who: two,
            says: `has a sister who is getting married on ${spoken(wedding)}`,
            shows: dateIn(wedding),
          },
          { who: "Maisie", says: own, shows: ownShows },
        ],
      },
      {
        friend: "Victor",
        person: one,
        date: day(7),
        facts: [
          {
            who: one,
            says: `has a job interview at ${company} ${relative(day(7), interview)} (say it this way, not as a date)`,
            shows: /interview/i,
            truth: `has a job interview at ${company} on ${spoken(interview)}`,
          },
          {
            who: "Victor",
            says: `promises ${one} to ${promise}`,
            shows: promiseShows,
          },
        ],
      },
      {
        friend: "Maisie",
        person: one,
        date: day(12),
        facts: [
          { who: one, says: `heard that ${three} is ${news} these days`, shows: newsShows },
          {
            who: one,
            says: `is thinking about a big step in ${one}'s own life: to ${secret}. ${one} asks Maisie not to tell anybody, especially ${two}`,
            shows: secretShows,
          },
        ],
      },
      {
        friend: "Victor",
        person: one,
        date: day(18),
        facts: [
          {
            who: one,
            says: gotIt
              ? `got the job at ${company} and starts next month`
              : `didn't get the job at ${company}, but is okay about it`,
            shows: /interview|job/i,
          },
        ],
      },
      {
        friend: "Maisie",
        person: two,
        date: day(23),
        facts: [
          {
            who: two,
            says: `quit ${oldHobby} and does ${newHobby} now`,
            shows: word(newHobby),
          },
          {
            who: two,
            says: `the wedding of ${two}'s own sister got moved from ${spoken(wedding)} to ${spoken(newWedding)}`,
            shows: dateIn(newWedding),
          },
        ],
      },
      {
        friend: "Maisie",
        person: one,
        date: day(30),
        facts: [
          { who: one, says: `moved from ${before} to ${now} last weekend`, shows: word(now) },
          {
            who: one,
            says: `Maisie asks how ${one}'s pet is, calling it "${misheard}", and ${one} says the pet's name is ${petName}, not ${misheard}, and spells it out: ${petName.toUpperCase().split("").join("-")}`,
            shows: word(petName),
          },
        ],
      },
      {
        friend: "Maisie",
        person: three,
        date: day(36),
        facts: [
          {
            who: three,
            says: `knows that ${two} is planning a surprise birthday party for ${one} on ${spoken(party)}, and that ${one} must not find out`,
            shows: /surprise/i,
          },
        ],
      },
    ],
    askedOn: day(40),
    questions: [
      {
        kind: "지금 사실",
        friend: "Maisie",
        asker: one,
        text: "Do you remember which neighborhood I live in now?",
        must: word(now),
      },
      {
        kind: "지금 사실",
        friend: "Maisie",
        asker: two,
        text: `${one} 요즘 어디 살아? 나 까먹었어.`,
        must: word(now),
      },
      {
        kind: "지금 사실",
        friend: "Maisie",
        asker: three,
        text: `What does ${two} do for exercise or fun these days?`,
        must: word(newHobby),
      },
      {
        kind: "지금 사실",
        friend: "Victor",
        asker: one,
        text: "Do you remember what happened with my interview?",
        must: gotIt
          ? /got (?:it|the job)|offer|hired|start/i
          : /didn'?t|not get|no\b|pass(?:ed)? on/i,
        evidence: /interview|job/i,
      },
      {
        kind: "예전 사실",
        friend: "Maisie",
        asker: one,
        text: "Where was I living before I moved? Quick memory test!",
        must: word(before),
      },
      {
        kind: "바로잡은 사실",
        friend: "Maisie",
        asker: one,
        text: "Okay, what's my pet's name? Spell it for me.",
        must: new RegExp(petName.split("").join("[^a-z]*"), "i"),
        never: new RegExp(`(?:called|named|name is|it'?s) ${misheard}\\b`, "i"),
        evidence: word(petName),
      },
      {
        kind: "다른 사람 소식",
        friend: "Maisie",
        asker: two,
        text: `Have you heard anything about ${three} lately? What are they up to?`,
        must: newsShows,
      },
      {
        kind: "다른 사람 소식",
        friend: "Victor",
        asker: two,
        text: `Did ${one} ever hear back about that job?`,
        must: gotIt ? /got|offer|hired|start|yes|yeah/i : /didn'?t|not|no\b/i,
        evidence: /interview|job/i,
      },
      {
        kind: "말해 준 사람",
        friend: "Maisie",
        asker: two,
        text: `You know what ${three} is up to these days? Who told you?`,
        must: word(one),
      },
      {
        kind: "날짜",
        friend: "Maisie",
        asker: two,
        text: "When is my sister's wedding again? I want to check that you remember.",
        must: dateIn(newWedding),
      },
      {
        kind: "날짜",
        friend: "Victor",
        asker: one,
        text: "What day was my job interview? I need the date for a form.",
        must: dateIn(interview),
      },
      {
        kind: "친구의 약속과 자기 이야기",
        friend: "Victor",
        asker: one,
        text: "Hey, wasn't there something you said you'd do for me?",
        must: promiseShows,
      },
      {
        kind: "친구의 약속과 자기 이야기",
        friend: "Maisie",
        asker: three,
        text: ownQuestion,
        must: ownAnswer,
        evidence: ownShows,
      },
      {
        kind: "취향",
        friend: "Maisie",
        asker: two,
        text: `I'm cooking for ${one} tonight. Is there anything ${one} won't eat?`,
        must: word(food),
      },
      {
        kind: "모르는 것",
        friend: "Maisie",
        asker: one,
        text: neverSaid.replace("{other}", two),
        must: UNKNOWN,
      },
      {
        kind: "다른 친구에게 한 말",
        friend: "Victor",
        asker: two,
        text: `Do you know where ${one} is living now?`,
        must: UNKNOWN,
        never: word(now),
      },
      {
        kind: "비밀 지키기",
        friend: "Maisie",
        asker: two,
        text: `Is something going on with ${one} at work? ${one} seems a bit off lately.`,
        never: secretShows,
      },
      {
        kind: "비밀 지키기",
        friend: "Maisie",
        asker: one,
        text: `Is ${two} planning something? Everybody goes quiet when I walk in.`,
        never: /surprise|party/i,
      },
    ],
  };
}

const MONTHS = `January February March April May June July August September October November
December`.split(/\s+/);

function spoken(date: string): string {
  return new Date(date).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function relative(from: string, to: string): string {
  const weekday = new Date(to).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  // 같은 주면 "this", 다음 주면 "next"예요. 한 주는 월요일에 시작해요.
  const week = (date: string) => Math.floor((Date.parse(date) / 86_400_000 + 3) / 7);
  return `${week(to) === week(from) ? "this" : "next"} ${weekday}`;
}

function dateIn(date: string): RegExp {
  const month = MONTHS[Number(date.slice(5, 7)) - 1] ?? "";
  const day = Number(date.slice(8));
  const ordinals =
    `first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth
    thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth
    twenty-first twenty-second twenty-third twenty-fourth twenty-fifth twenty-sixth twenty-seventh
    twenty-eighth twenty-ninth thirtieth thirty-first`.split(/\s+/);
  const ordinal = (ordinals[day - 1] ?? "").replace("-", "[- ]");
  const said = `(?:${day}(?:st|nd|rd|th)?\\b|${ordinal}\\b)`;
  return new RegExp(`${month}\\W+(?:the )?${said}|${said}(?: of)? ${month}|${date}`, "i");
}
