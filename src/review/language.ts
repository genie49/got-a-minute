import { z } from "zod";
import type { Said } from "../conversation/turn.ts";
import { withoutNods } from "../learning/nods.ts";
import { transcriptOf } from "../memory/notes.ts";
import type { Clerk } from "./clerk.ts";

/** 통화에서 찾은, 다음에 써먹을 말이에요. */
export interface Phrase {
  /** 통화에서 실제로 한 말 */
  quote: string;
  /** 다른 문장에도 쓸 수 있는 자연스러운 영어 표현 */
  say: string;
  /** 한국어 뜻 */
  meaning: string;
  example: string;
  /** 표현의 level과 같은 눈금이에요. */
  level: number;
  /** 이 이야기가 아닌 데서도 쓸 말인지예요. 아니면 피드백에만 쓰고 연습할 표현으로 삼지 않아요. */
  isReusable: boolean;
}

export interface Better {
  quote: string;
  say: string;
}

export interface LanguageReview {
  /** 무슨 이야기를 했는지 한국어 한 문장 */
  summary: string;
  /** 하고 싶었는데 영어로 나오지 않은 말 */
  stuck: Phrase[];
  /** 친구가 했는데 알아듣지 못한 말 */
  missed: Phrase[];
  /** 뜻은 통했지만 더 자연스럽게 할 수 있는 말 */
  better: Better[];
  /** 썼지만 뜻이나 모양이 틀린 표현의 id */
  misused: string[];
}

export interface CallToReview {
  friend: string;
  person: string;
  said: Said[];
  /** 사용자가 쓴 표현들. 코드가 글에서 찾아낸 것이에요. */
  used: { id: string; say: string; quote: string }[];
}

const MOST_PHRASES = 5;
/** 이보다 길면 표현이 아니라 그 사람이 하려던 말을 통째로 옮긴 거예요. */
const MOST_WORDS = 6;
const MOST_BETTER = 3;

/** 쉬운 것부터예요. 숫자로 물으면 통화마다 눈금이 달라져서 이름으로 물어요. */
const HARD = ["beginner", "everyday", "fluent", "idiom"] as const;

const phrase = z.object({
  quote: z.string(),
  say: z.string(),
  meaning: z.string(),
  example: z.string(),
  hard: z.enum(HARD),
  again: z.boolean(),
});
// 하지 말라고 적은 것도 자꾸 적어서, 스스로 가려 표시하게 하고 코드로 걸러요.
const shape = z.object({
  summary: z.string(),
  stuck: z.array(phrase.extend({ is_name: z.boolean() })),
  missed: z.array(phrase),
  better: z.array(
    z.object({ quote: z.string(), sounds: z.enum(["wrong", "odd", "fine"]), say: z.string() }),
  ),
  misused: z.array(z.number().int()),
});

/** 통화에서 사용자가 어디서 막혔고 무엇을 못 알아들었는지 찾아요. 실제로 하지 않은 말을 인용한 것은 버려요. */
export async function reviewLanguage(clerk: Clerk, call: CallToReview): Promise<LanguageReview> {
  const { person, friend, said, used } = call;
  const found = await clerk.fill({
    instructions: instructionsFor(call),
    text: [
      `The call:\n${transcriptOf(said, friend, person)}`,
      used.length > 0
        ? `Expressions ${person} used:\n${used.map(({ say, quote }, index) => `${index + 1}. "${say}" in: ${quote}`).join("\n")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n"),
    shape,
  });
  const theySaid = (quote: string) => isSaid(said, quote);
  const asPhrase = ({ quote, say, meaning, example, hard, again }: z.infer<typeof phrase>) => {
    const level = HARD.indexOf(hard) + 1;
    const isShort = (say.match(/[\w'’]+/g)?.length ?? 0) <= MOST_WORDS;
    const isReusable = again && isShort && !hasName(say);
    return { quote, say, meaning, example, level, isReusable };
  };
  return {
    summary: found.summary,
    stuck: found.stuck
      .filter(({ quote, is_name }) => theySaid(quote) && isBroken(quote) && !is_name)
      .slice(0, MOST_PHRASES)
      .map(asPhrase),
    missed: found.missed
      .filter((one) => didAsk(said, one))
      .slice(0, MOST_PHRASES)
      .map(asPhrase),
    better: found.better
      .filter(({ quote, sounds, say }) => {
        return sounds !== "fine" && theySaid(quote) && letters(quote) !== letters(say);
      })
      .slice(0, MOST_BETTER)
      .map(({ quote, say }) => ({ quote, say })),
    misused: found.misused.flatMap((number) => used[number - 1]?.id ?? []),
  };
}

function instructionsFor({ friend, person }: CallToReview): string {
  return `You help ${person}, a Korean speaker, get more out of phone calls with ${friend}, a friend who speaks only English. Read the call and fill in the form. Someone else will talk it over with ${person} later, so be exact and pick only what's worth it.

summary: what the two of them talked about, in one short Korean sentence.

stuck: moments when ${person} couldn't get something out in English: a Korean word in the middle of an English sentence, or a sentence dropped halfway. Go through the call for every Korean word. It counts even when ${friend} then came up with the English for it. It doesn't count when ${person} had the right English after all, or when the Korean is only a filler like "음", "그 뭐지" or "아 맞다". A sentence that came out in English with mistakes isn't stuck either. That goes under better.
- quote: ${person}'s own words, copied exactly, one line or part of one.
- say: the everyday English for it, as the two to six words people reuse in all kinds of sentences: "slipped my mind", "proud of myself", "under a lot of stress", "talk … into it". Leave out the subject, names, and anything else about this one call. Put … only where other words go in the middle. One version, in lowercase, no slashes.
- meaning: what those words mean, in Korean.
- example: one short, natural sentence with those words in it, exactly as you wrote them in say.
- hard: how hard those words are for a Korean learner. "beginner" is one of the first few hundred words, like "cat", "hungry" or "go home". "everyday" is what people say all the time, like "running late" or "sold out". "fluent" takes years of talking, like "get on my nerves" or "swamped". "idiom" means something you can't tell from the words, like "play it by ear".
- again: true when ${person} could say those exact words next month to somebody else about something else. False when they only work in this story, like "came with the roof" or "the cat is the boss".
- is_name: true when the Korean is just the name of a dish, a place, a brand or a person.

missed: things ${friend} said that ${person} clearly didn't understand: asked what it meant, took it literally, answered something else, or said they didn't get it. Not hearing something because of noise doesn't count. Same boxes without is_name, but quote is ${friend}'s words.

better: up to ${MOST_BETTER} things ${person} said in English that a friend would put differently. Start with what gets in the way of the meaning and what Korean speakers keep getting wrong, like "many stress" or "I'm boring" for being bored. Skip one-off slips such as a missing "the". Someone who speaks well needs none.
- quote: ${person}'s own words, copied exactly.
- sounds: how that sounds to ${friend}. "wrong" when it's broken English, "odd" when nobody says it that way, "fine" when plenty of Americans would say it just like that.
- say: the whole thing said naturally.

misused: numbers of the listed expressions that ${person} used with the wrong meaning or a broken form. Usually none.

Any list can be empty.`;
}

/**
 * 막힌 말은 그 사람만의 연습 표현이 되는데, 모델은 틀렸지만 끝까지 한 말도 자꾸 막힌 말로 쳐요. 한국어가
 * 섞였거나 하다 만 말만 받아요. "음"이나 "네"만 한국어로 했으면 막힌 것이 아니에요.
 */
function isBroken(quote: string): boolean {
  const said = withoutNods(quote);
  return /\p{Script=Hangul}|\p{L}.*(?:\.\.|…|[-–—])\W*$/u.test(said);
}

/** 되묻는 말이면 으레 들어 있어서, 무엇을 되물었는지 알려 주지 않는 낱말이에요. */
const SMALL_WORDS = new Set(
  "a an the i you he she it we they me my your this that is are was were am be do does did what why where who how when mean means to of in on at for with and or but so no not".split(
    " ",
  ),
);
const IT = "(?:it|you|(?:that|this)(?: (?:one|word|expression|phrase))?)";
/** "What does it means?"나 "I don't know what is that."처럼 틀리게 말하기도 해요. */
const WHAT_IT_MEANS = `what(?:'s| is| does| do)? ${IT}(?:'s| is| said)?(?: mean(?:s|ing)?)?(?: by (?:it|that|this))?`;
/** "I'm not sure what you want for your birthday."처럼 말이 이어지면 다른 이야기예요. */
const DONE = "(?: there| at all)?\\s*(?:[.!?,]|$)";
const NOT_GETTING_IT = new RegExp(
  [
    `(?:n'?t|\\b(?:can)?not) (?:really )?(?:understand|(?:catch|follow|get(?:ting)?)(?: ${IT})?${DONE}|get what)`,
    "\\bdo(?:n'?t| not) know (?:that|this|the) (?:one|word|expression|phrase|meaning)",
    `\\b(?:do(?:n'?t| not) know|not sure|no idea) ${WHAT_IT_MEANS}${DONE}`,
    "\\b(?:(?:never|haven'?t) heard|first time (?:hearing|to hear)) (?:of )?(?:it|that|this)",
    `\\b${WHAT_IT_MEANS}\\s*\\?`,
    "\\bwhat(?:'s| is| does)? (?:means?\\s*\\?|(?:the )?meaning)",
    "\\b(?:sorry|pardon|huh)(?: me)?(?:,? what)?\\s*\\?",
    "(?:무슨|뭔|어떤) (?:뜻|말|소리|의미)|뜻이 (?:뭐|뭔)|뭐(?:야|예요|라고)",
    // "그게 뭐지, the machine for cooking rice"는 영어를 떠올리느라 하는 말이에요.
    "[그이](?:게|거|건) (?:뭐(?:지|죠|에요)\\s*(?:[?!]|\\.(?!\\.)|$)|뭔데|뭔지)",
    "모르겠|모르는 (?:말|단어|표현)|(?:말|단어|표현)[은을]? 몰라|못 ?알아",
    "이해가? ?(?:안|못)|이해를 못 했|처음 (?:듣|들(?!어[가간갔오온왔]))",
  ].join("|"),
  "i",
);

/**
 * 못 알아들은 말도 연습 표현이 되는데, 모델은 어려워 보이는 말이면 사용자가 못 알아들었다고 지레짐작해요.
 * 사용자가 바로 다음에 그 말을 되묻거나 모르겠다고 한 것만 받아요.
 */
function didAsk(said: Said[], { quote, say }: Pick<Phrase, "quote" | "say">): boolean {
  const lines = said.filter(({ who }) => who !== "note");
  const isTheirs = ({ who }: Said) => who === "user";
  return lines.some(({ who, text }, index) => {
    if (who !== "friend" || !letters(text).includes(letters(quote))) return false;
    const next = lines.slice(index);
    const from = next.findIndex(isTheirs);
    if (from < 0) return false;
    const to = next.findIndex((line, at) => at > from && !isTheirs(line));
    const textOf = (some: Said[]) => some.map(({ text }) => text).join(" ");
    const reply = textOf(next.slice(from, to < 0 ? undefined : to));
    const heard = bigWordsIn(textOf(next.slice(0, from)));
    const asked = bigWordsIn((reply.match(/[^.!?…]+\?/g) ?? []).join(" "));
    // "swamped"를 듣고 "Swamp?"라고 되묻기도 해요.
    const isAsked = (word: string) =>
      asked.some((one) => one === word || (one.length > 3 && word.startsWith(one)));
    const repeated = heard.filter(isAsked);
    if (repeated.length > 0) return bigWordsIn(say).some((word) => repeated.includes(word));
    return NOT_GETTING_IT.test(reply);
  });
}

function bigWordsIn(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  return words.filter((word) => !SMALL_WORDS.has(word));
}

/** 이름이 든 말은 그 이야기에서만 쓸 수 있어요. */
function hasName(say: string): boolean {
  return /\b\p{Lu}\p{Ll}/u.test(say);
}

/** 사용자가 정말 한 말인지예요. 받아 적은 글과 문장부호나 띄어쓰기만 다르면 같은 말로 봐요. */
function isSaid(said: Said[], quote: string): boolean {
  const wanted = letters(quote);
  const whole = said.filter(({ who }) => who === "user").map(({ text }) => letters(text));
  return wanted.length > 1 && whole.join("").includes(wanted);
}

function letters(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}
