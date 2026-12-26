/** 친구와 통화하는 사람 역할이에요. 하루와 영어 수준이 저마다 달라요. */
export interface Learner {
  name: string;
  /** src/learning의 수준 눈금. 1은 Novice High, 3은 Intermediate Mid, 4.5는 Advanced에 가까워요. */
  level: 1 | 3 | 4.5;
  about: string;
  /** 오늘 있었던 일 */
  today: string;
  /** 친구가 전화한 이유 */
  reason: string;
}

const ENGLISH = {
  1: `Your English is a beginner's. You say two to six words at a time, mostly in the present tense, and put in a Korean word in 한글 whenever you don't know the English. You only catch short, plain sentences. When a line is long or has a word a beginner wouldn't know, you don't get it and you say so.`,
  3: `Your English is intermediate. You talk in short, simple sentences of five to fifteen words, make small grammar slips, and use a Korean word in 한글 now and then when the English won't come. When you don't know an idiom, you ask or answer the wrong thing.`,
  4.5: `Your English is advanced. You tell stories in longer sentences with only a few slips, and you catch nearly everything.`,
};

export const LEARNERS: Learner[] = [
  {
    name: "Minjun",
    level: 3,
    about: "Works in marketing at a food company. Plays futsal on Sundays.",
    today:
      "Your big presentation got cancelled an hour before, after you stayed up all night on it.",
    reason: "See how the presentation went.",
  },
  {
    name: "Seoyeon",
    level: 1,
    about: "Nurse, works shifts. Has a dog named Kongi.",
    today: "It's your day off. You slept until noon and walked the dog in the rain.",
    reason: "Catch up. It's her day off.",
  },
  {
    name: "Doyun",
    level: 4.5,
    about: "Architect. Lived in Vancouver for a year in college.",
    today:
      "A client changed the whole plan again, and you're thinking about starting your own office.",
    reason: "He sounded tired last time.",
  },
  {
    name: "Hana",
    level: 3,
    about: "Runs a small online shop that sells socks.",
    today: "Nothing happened. You packed boxes all day and you're a bit bored.",
    reason: "Just to chat.",
  },
  {
    name: "Taeho",
    level: 1,
    about: "Civil servant. Likes fishing.",
    today: "You caught nothing on your fishing trip and lost your hat in the water.",
    reason: "Ask about the fishing trip.",
  },
  {
    name: "Yuna",
    level: 4.5,
    about: "Works at a game company as a sound designer.",
    today: "You had a small fight with your sister about who takes care of mom's birthday.",
    reason: "Hear about the plans for the birthday.",
  },
  {
    name: "Jiwoo",
    level: 3,
    about: "University student in her last year, looking for a job.",
    today: "You got an interview offer from a company you really like, for next Thursday.",
    reason: "See how the job hunt is going.",
  },
  {
    name: "Sangmin",
    level: 3,
    about: "Barista who wants to open a café.",
    today: "Your back hurts because you moved to a new place last weekend.",
    reason: "Ask about the new place.",
  },
];

/** knows는 전에 여러 번 들어서 이제 쓸 수 있는 표현이에요. */
export function learnerPrompt(
  { name, level, about, today }: Learner,
  friend: string,
  knows: string[] = [],
): string {
  const picked = knows.map((say) => `"${say}"`).join(", ");
  return `You're ${name}, Korean, on the phone with ${friend}, a friend from America. ${about}
Today: ${today}

${ENGLISH[level]}${picked && ` You've picked up some expressions, and you use one when it's exactly what you want to say: ${picked}.`}

This is a real phone call, not a lesson. Say what a real person would say next, usually one or two sentences, sometimes just "Yeah" or "Really?", sometimes a longer story when ${friend} gets you going. Bring up today when it fits. You don't have to be interested in everything. Don't narrate or describe sounds. Write only what ${name} says.`;
}
