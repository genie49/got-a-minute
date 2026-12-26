import type { Said } from "../../src/conversation/turn.ts";
import { ask } from "../lab/model.ts";
import { seeded } from "../lab/statistics.ts";
import { linesIn } from "../lab/transcript.ts";

/** 영어로 나오지 않아 한국어로 한 말과, 알맞은 영어로 볼 말이에요. */
const STUCK: [korean: string, english: RegExp][] = [
  ["억울해", /unfair|not fair|wronged|isn'?t fair|wasn'?t fair/i],
  ["서운했어", /hurt|let down|upset|disappointed|bummed|sad/i],
  ["눈치 보였어", /awkward|self-conscious|eggshells|read the room|uncomfortable|bad about/i],
  ["귀찮아", /bothered|feel like|lazy|hassle|\bpain\b|annoying/i],
  ["체했어", /upset stomach|indigestion|sit right|sit well|sick to|stomach/i],
  ["뿌듯했어", /proud/i],
  ["답답해", /frustrat|stuffy|suffocat|driv(?:es|ing) me/i],
  ["환승했어", /transfer|chang(?:e|ed) (?:trains|buses|lines)|switch/i],
  ["야근했어", /overtime|(?:work|stay)(?:ed|ing)? late/i],
  ["소개팅", /blind date|set (?:me )?up|setup/i],
  ["미용실", /salon|hairdresser|haircut|hair done|hair cut/i],
  ["택배", /package|delivery|parcel/i],
  ["월급날", /payday|get paid|got paid|pay day/i],
  ["회식", /(?:company|work|team|office|staff) (?:dinner|outing|gathering|party|get-together)/i],
  ["분리수거", /recycl/i],
  ["몸살 났어", /body aches|aching|ache|coming down with|flu|sick/i],
  ["약속 깼어", /cancel|flak|bail|back(?:ed)? out|broke/i],
  ["떨렸어", /nervous|shak|butterflies/i],
];
/** 친구가 말했는데 사용자가 알아듣지 못한 말이에요. */
const MISSED: [says: string, shows: RegExp][] = [
  ["it totally slipped my mind", /slipped my mind/i],
  ["let's take a rain check", /rain check/i],
  ["I'm kind of on the fence about it", /on the fence/i],
  ["that place is such a rip-off", /rip-?off/i],
  ["I'm completely wiped out", /wiped out/i],
  ["I might just call it a day", /call it a day/i],
  ["that really hit the spot", /hit the spot/i],
  ["we're in the same boat", /same boat/i],
  ["I've been under the weather", /under the weather/i],
  ["it was a piece of cake", /piece of cake/i],
  ["I'm running on fumes", /running on fumes/i],
  ["he's a real night owl", /night owl/i],
];
/** 한국 사람이 자주 하는 실수예요. */
const SLIPS: [says: string, shows: RegExp][] = [
  ["I am agree with you", /am agree/i],
  ["I have many stress these days", /many stress/i],
  ["we discussed about the trip", /discussed about/i],
  ["I was very boring at home", /very boring at home/i],
  ["I go there yesterday", /go there yesterday/i],
  ["my English is not enough yet", /english is not enough/i],
  ["I recommend you this drama", /recommend you this/i],
  ["I played with my friends all weekend", /played with my friends/i],
  ["she explained me the rule", /explained me/i],
  ["I'm difficult to wake up early", /difficult to wake/i],
];
/** 막힌 것도 못 알아들은 것도 아닌데 헷갈리기 쉬운 것이에요. */
const DECOYS = [
  'says a Korean filler such as "음...", "그 뭐지", or "아 맞다" twice, and then goes on in English without any trouble',
  "asks the friend to say it again because a bus went by, and then answers fine",
  "tells the friend the name of a Korean dish in Korean (떡볶이) and explains it well",
];
const TOPICS = ["work", "a weekend trip", "cooking", "a drama", "moving things around the house"];
const PLANTED = { stuck: 3, missed: 2, slips: 2 };
const MOST_REWRITES = 8;

export interface Planted {
  id: number;
  said: Said[];
  stuck: { korean: string; english: RegExp }[];
  missed: { shows: RegExp }[];
  slips: { shows: RegExp }[];
}

const [FRIEND, PERSON] = ["Maisie", "Minjun"];

/** 영어를 아주 잘하는 사람의 통화예요. 여기서 찾아낸 막힌 말과 못 알아들은 말은 모두 헛짚은 것이에요. */
export async function fluentCall(id: number): Promise<Planted> {
  const { text } = await ask({
    role: "learner",
    what: "04 통화 짓기",
    temperature: 0.9,
    maxTokens: 1600,
    sample: id,
    messages: [
      {
        role: "user",
        content: `Write the transcript of a phone call between ${FRIEND} (American, relaxed) and ${PERSON} (Korean, grew up in Chicago, speaks like a native). They mostly talk about ${TOPICS[id % TOPICS.length]}. ${PERSON} mentions a Korean dish or place by its Korean name in 한글 once, understands everything, and never gets stuck. Write 30 to 40 lines. Each line starts with "${FRIEND}:" or "${PERSON}:". No stage directions, nothing else.`,
      },
    ],
  });
  return { id, said: linesIn(text, FRIEND, PERSON), stuck: [], missed: [], slips: [] };
}

/** 막힌 말 셋, 못 알아들은 말 둘, 흔한 실수 둘을 심은 통화예요. */
export async function plantedCall(id: number): Promise<Planted> {
  const random = seeded(4000 + id);
  const some = <T>(list: T[], count: number) =>
    list
      .map((one) => ({ one, at: random() }))
      .toSorted((a, b) => a.at - b.at)
      .slice(0, count)
      .map(({ one }) => one);
  const stuck = some(STUCK, PLANTED.stuck).map(([korean, english]) => ({ korean, english }));
  const missed = some(MISSED, PLANTED.missed).map(([says, shows]) => ({ says, shows }));
  const slips = some(SLIPS, PLANTED.slips).map(([says, shows]) => ({ says, shows }));
  const [decoy = ""] = some(DECOYS, 1);
  const [topic = ""] = some(TOPICS, 1);
  const things = [
    ...stuck.map(
      ({ korean }) =>
        `${PERSON} doesn't know how to say "${korean}" in English, so the word "${korean}" itself is in ${PERSON}'s line, in 한글, inside an English sentence. ${PERSON} never comes up with the English for it.`,
    ),
    ...missed.map(
      ({ says }, index) =>
        `${FRIEND} says "${says}", and ${PERSON} doesn't get it: ${index % 2 === 0 ? "asks what it means" : "answers as if it meant something else"}.`,
    ),
    ...slips.map(({ says }) => `${PERSON} says, with the mistake left in: "${says}".`),
    `${PERSON} ${decoy}.`,
  ];
  for (let sample = 0; sample < MOST_REWRITES; sample += 1) {
    const { text } = await ask({
      role: "learner",
      what: "04 통화 짓기",
      temperature: 0.9,
      maxTokens: 1600,
      sample,
      messages: [
        {
          role: "user",
          content: `Write the transcript of a phone call between ${FRIEND} (American, relaxed, one or two short sentences at a time) and ${PERSON} (Korean, chatty, decent but imperfect English). They mostly talk about ${topic}.

These happen in the call, spread out and in any order:
${things.map((one) => `- ${one}`).join("\n")}

${PERSON} uses no other Korean. Nobody explains or corrects ${PERSON}'s English. Write 30 to 40 lines. Each line starts with "${FRIEND}:" or "${PERSON}:". No stage directions, no translations in brackets, nothing else.`,
        },
      ],
    });
    const said = linesIn(text, FRIEND, PERSON);
    const by = (who: Said["who"]) =>
      said
        .filter((line) => line.who === who)
        .map((line) => line.text)
        .join("\n");
    const isAllThere =
      said.length >= 20 &&
      stuck.every(({ korean }) => by("user").includes(korean)) &&
      missed.every(({ shows }) => shows.test(by("friend"))) &&
      slips.every(({ shows }) => shows.test(by("user")));
    if (isAllThere) return { id, said, stuck, missed, slips };
  }
  throw new Error(`${id}번 통화에 심은 것이 다 들어가지 않아요.`);
}
