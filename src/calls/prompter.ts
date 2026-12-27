import type { Brain, Message } from "../conversation/parts.ts";
import { isListening, withoutHangUp } from "../conversation/signs.ts";
import type { Person } from "../group/people.ts";
import { type Expression, findIn } from "../learning/expressions.ts";
import { asksSlower } from "./pace.ts";

// 브리핑에 적어 둔 규칙은 통화가 길어지면 잘 지켜지지 않아요. 셀 수 있는 것은 코드가 세고, 말하기 직전에
// 한 줄로 알려 줘요. 무엇이 얼마나 달라지는지는 docs/experiments/0005-friend-talk.md에 있어요.

export type Phrase = Pick<Expression, "say" | "pattern">;

export interface Cues {
  /** 친구 이름 */
  friend: string;
  /** 둘 다 아는 다른 사용자들 */
  others: Pick<Person, "name" | "goesBy">[];
  /** 이번 통화에 섞고 싶은 표현 */
  phrases: Phrase[];
  /** 한 번에 이만큼 말했으면 문장이 끝나는 곳에서 멈춰요. */
  enoughWords: number;
  minutesLeft: () => number;
}

/** 모델은 그냥 두면 말끝마다 물어서 수다가 면접이 돼요. */
const ASKED =
  "[You asked something last time, so don't ask anything now. React, or say something of your own, and leave it there.]";
/** 소리는 코드가 늦춰요. 친구는 못 알아들은 말을 다시 해 주면 돼요. */
const SLOWED =
  '[You\'re talking slower now, so don\'t make a thing of it. Say "sure" or "sorry", then say your last thing again in easier, shorter words.]';
/** 그냥 두면 "그런 말 안 했어" 하고 따지거나, 엉뚱한 말을 듣고 상대 탓을 하거나, 입을 다물어요. */
const LOST =
  "[They didn't get you, and that's on you, never on them. Say your last thing again in easier, shorter words, with a quick sorry only if you haven't said one lately. Don't go over who said what.]";
/** 그냥 두면 들은 적 없는 일을 지어내서 대답해요. 셋이 진짜로 아는 사이라 오해가 생길 수 있어요. */
const onlyWhatYouHeard = (name: string) =>
  `[You don't tell on your friends. About ${name}, say only what's written above. If nothing there answers them, say they'd have to ask ${name}, and tell one on yourself if you like.]`;
const ASKING = /\?|\btell me\b|(?:해|알려) ?줘/i;
/** 이름 없이 이어서 물을 때 쓰는 말이에요. 이만큼 앞의 말까지 보고 누구인지 알아내요. */
const THIRD_PERSON = /\b(?:he|she|they|him|her|them|his|hers|their)\b|걔|그 ?(?:사람|친구|애)/i;
const RECENT_LINES = 6;
/** 다른 사람이나 다른 일을 모르겠다는 말("I don't understand him")은 넘어가요. */
const DID_NOT_GET =
  /\b(?:(?:do|did|could)(?:n['’]t| not)|can(?:['’]t|not)) (?:really |quite )?(?:(?:understand|hear)(?: (?:you|that|it))?|(?:get|catch) (?:you|that)|(?:understand|get|hear|catch) what (?:you|did you)\b[^.?!,]*)\s*(?=[.?!,]|$)|\bsay (?:that|it) again\b|못 ?(?:알아|들었)|이해(?:가|를)? ?(?:못|안)|무슨 (?:말|소리)(?:이야|이에요|인지|야)/i;
const WHAT =
  /^[^\p{L}]*(?:(?:hu+h|hm+|what|sorry|pardon|excuse me|뭐(?:라[고구])?요?|네|응|어)[^\p{L}]*)+\?[^\p{L}]*$/iu;
/** 이만큼 남으면 친구가 슬슬 끊을 준비를 해요. */
const WRAP_UP_MINUTES = 1.5;
/** 표현을 하나 썼으면 이만큼 말할 동안은 더 권하지 않아요. */
const PHRASE_GAP = 3;
/** 문단이 바뀌어도, "Ugh."처럼 짧은 감탄만 한 것이면 이어서 말하게 해요. */
const FEW_WORDS = 4;
/** 말끝을 흐리는 "..."와 "a.m.", "Mr.", "F.B.I." 뒤에는 아직 할 말이 남아 있어요. "So do I."는 끝난 거예요. */
const SENTENCE_END =
  /(?<![.…]|\b(?:[ap]\.m|Mrs?|Ms|Dr|St|Mt|vs|[A-HJ-Z]|(?<=\.)I)(?=\.))[.!?](?!\.)[!?]*["'”’)]*(?=\s)/g;

/** 친구가 말하기 직전에 알려 줄 것을 덧붙이고, 나온 말에서 소리 내지 말아야 할 것과 넘치는 말을 덜어 내요. */
export function prompted(brain: Brain, cues: Cues): Brain {
  const { friend, others, phrases, enoughWords, minutesLeft } = cues;
  return {
    answer(messages, signal) {
      const notes = [timeNote(minutesLeft())];
      // 상대가 막혔거나 못 알아들었다는 표시가 있으면 그 말을 돕는 것이 먼저예요.
      if (!notes[0] && isSpeech(messages)) {
        const heard = messages.at(-1)?.content ?? "";
        const hasAsked = mine(messages).at(-1)?.includes("?") ?? false;
        const asked = askedAbout(messages, others);
        if (asksSlower(heard)) notes.push(SLOWED);
        else if (isLost(heard)) notes.push(LOST);
        else if (asked) notes.push(onlyWhatYouHeard(asked.goesBy));
        else notes.push(hasAsked ? ASKED : undefined, phraseNote(messages, phrases));
      }
      const pieces = brain.answer(withNotes(messages, notes), signal);
      return leavingRoom(withoutAsides(inEnglish(withoutName(pieces, friend))), enoughWords);
    },
  };
}

function withNotes(messages: Message[], notes: (string | undefined)[]): Message[] {
  const last = messages.at(-1);
  if (!last) return messages;
  const content = [...notes.filter(Boolean), last.content].join("\n");
  return [...messages.slice(0, -1), { ...last, content }];
}

function isSpeech(messages: Message[]): boolean {
  return !messages.at(-1)?.content.trimEnd().endsWith("]");
}

function isLost(heard: string): boolean {
  return DID_NOT_GET.test(heard) || WHAT.test(heard);
}

/** 둘 다 아는 다른 사용자를 두고 물었으면 그 사람이에요. */
function askedAbout(messages: Message[], others: Cues["others"]) {
  const lines = spokenIn(messages);
  const heard = lines.at(-1) ?? "";
  if (!ASKING.test(heard)) return undefined;
  for (const line of lines.slice(THIRD_PERSON.test(heard) ? -RECENT_LINES : -1).toReversed()) {
    const named = others.find((other) => isNamed(other, line));
    if (named) return named;
  }
  return undefined;
}

/** 친구가 부르는 영어 이름이나, 성을 뺀 한국 이름이 들렸는지 봐요. */
function isNamed({ name, goesBy }: Cues["others"][number], line: string): boolean {
  const given = /^\p{Script=Hangul}{3,}$/u.test(name) ? name.slice(-2) : name;
  // 영어 이름 뒤에는 "Minjun이"처럼 한국어 조사가 붙기도 해요.
  const spoken = new RegExp(`(?<![a-z])${goesBy.replaceAll(".", "\\.")}(?![a-z])`, "i");
  return spoken.test(line) || line.includes(given);
}

function timeNote(minutesLeft: number): string | undefined {
  if (minutesLeft > WRAP_UP_MINUTES) return undefined;
  if (minutesLeft > 0) {
    return "[You need to get going soon. Answer them, then start wrapping up the way friends do, without opening a new topic.]";
  }
  return "[You really have to go now. Say goodbye and end that line with [hang up].]";
}

/** 표현은 브리핑에만 적어 두면 거의 쓰지 않아요. */
function phraseNote(messages: Message[], phrases: Phrase[]): string | undefined {
  const lines = spokenIn(messages);
  const own = mine(messages);
  const left = phrases.filter((phrase) => !lines.some((line) => findIn(phrase, line)));
  const isRecent = own.slice(-PHRASE_GAP).some((line) => phrases.some((one) => findIn(one, line)));
  if (left.length === 0 || isRecent) return undefined;
  const list = left.map(({ say }) => `"${say}"`).join(", ");
  return `[If one of these is just how you'd put it right now, say it that way: ${list}. Otherwise forget them.]`;
}

function spokenIn(messages: Message[]): string[] {
  return messages.filter(({ role }) => role !== "system").map(({ content }) => content);
}

function mine(messages: Message[]): string[] {
  return messages.filter(({ role }) => role === "assistant").map(({ content }) => content);
}

/** 모델이 가끔 대본을 쓰듯 "Emma: "를 앞에 달아요. 한 번 달면 그 통화 내내 달아요. */
async function* withoutName(pieces: AsyncIterable<string>, name: string): AsyncIterable<string> {
  const label = `${name}:`;
  let start: string | undefined = "";
  for await (const piece of pieces) {
    if (start === undefined) {
      yield piece;
      continue;
    }
    start += piece;
    if (label.startsWith(start.trimStart())) continue;
    yield start.trimStart().startsWith(label) ? start.replace(label, "").trimStart() : start;
    start = undefined;
  }
  if (start && start.trim() !== label) yield start;
}

/** 영어로만 대답하라고 적어 두어도, 모델은 몇백 번에 한 번쯤 상대가 한 한국어를 그대로 따라 말해요. */
async function* inEnglish(pieces: AsyncIterable<string>): AsyncIterable<string> {
  for await (const piece of pieces) {
    const english = piece.replace(/\p{Script=Hangul}+/gu, "");
    if (english) yield english;
  }
}

/**
 * 모델이 가끔 [laughs]나 [pause]처럼 소리 내어 읽으면 안 되는 지문을 섞어 써요. 전화가 알아듣는 표시만 남기고
 * 빼요. 더 듣겠다는 표시는 답의 맨 앞에 올 때만 뜻이 있어요.
 */
async function* withoutAsides(pieces: AsyncIterable<string>): AsyncIterable<string> {
  let isFirst = true;
  let aside = "";
  for await (const piece of pieces) {
    let spoken = "";
    for (const letter of piece) {
      if (aside || letter === "[") aside += letter;
      else spoken += letter;
      if (letter !== "]") continue;
      if (isHangUp(aside) || (isFirst && !spoken.trim() && isListening(aside))) spoken += aside;
      aside = "";
    }
    if (spoken.trim()) isFirst = false;
    if (spoken) yield spoken;
  }
  if (isFirst && isListening(aside)) yield aside;
}

function isHangUp(aside: string): boolean {
  return withoutHangUp(aside) !== aside;
}

/**
 * 짧게 말하라고 적어 두어도 모델은 맞장구, 자기 이야기, 물음을 한꺼번에 쏟아 내요. 충분히 말했거나 문단이
 * 바뀌면 거기서 멈춰요. 말한 데까지만 기록에 남아서, 통화가 이어질수록 모델도 짧게 말해요.
 */
async function* leavingRoom(
  pieces: AsyncIterable<string>,
  enoughWords: number,
): AsyncIterable<string> {
  let written = "";
  let said = 0;
  let isEnough = false;
  for await (const piece of pieces) {
    written += piece;
    if (isEnough) continue;
    const end = endOfTurn(written, enoughWords);
    isEnough = end !== undefined;
    const text = written.slice(said, end);
    said += text.length;
    // 뒤에 빈칸이 있어야 목소리가 문장이 끝난 줄 알아요. 없으면 모델이 나머지를 다 쓸 때까지 읽지 않아요.
    if (isEnough) yield `${text} `;
    else if (text) yield text;
  }
  // 인사하고 문단을 바꾼 뒤에 끊겠다고 적기도 해요.
  if (isEnough && isHangUp(written.slice(said))) yield "[hang up]";
}

function endOfTurn(written: string, enoughWords: number): number | undefined {
  for (const { 0: close, index } of written.matchAll(SENTENCE_END)) {
    const end = index + close.length;
    const words = written.slice(0, end).trim().split(/\s+/).length;
    const isNewParagraph = /^[^\S\n]*\n/.test(written.slice(end));
    if (words >= enoughWords || (isNewParagraph && words >= FEW_WORDS)) return end;
  }
  return undefined;
}
