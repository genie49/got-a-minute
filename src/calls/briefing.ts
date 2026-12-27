import type { News, Story } from "../friends/news.ts";
import { daysBetween, localDate } from "../group/local-time.ts";
import type { Expression } from "../learning/expressions.ts";
import { canHear, type Memory } from "../memory/memories.ts";
import type { History } from "./calls.ts";
import type { PeopleOnCall } from "./people.ts";
import { spokenAgo, spokenDate, spokenNow } from "./spoken-date.ts";

/** 이번 통화에 필요한 것이에요. 친구 모델에는 이것으로 쓴 글과 통화 규칙만 보여요. */
export interface Facts extends PeopleOnCall {
  caller: "friend" | "user";
  now: Date;
  /** 호스트가 적은 전화한 이유. 사용자가 걸었으면 비어 있어요. */
  reason: string;
  history: History;
  /** 친구에게 요즘 있는 일 */
  stories: Story[];
  /** 다른 친구에게 요즘 있는 일. 둘은 친해서 서로 알아요. */
  otherStories: Story[];
  /** 이 친구가 기억하는 모든 것 */
  memories: Memory[];
  /** 이번 통화에 섞고 싶은 표현 */
  phrases: Expression[];
  level: number;
}

/** 한 통화에서 꺼낼 만한 친구 소식의 수 */
const MOST_STORIES = 2;
/** 이미 해 준 이야기의 수. 상대가 "그 밴은 어떻게 됐어?" 하고 물으면 알아야 해요. */
const MOST_TOLD = 6;
/** 이어지는 이야기는 최근 몇 토막만 있으면 앞뒤가 이어져요. */
const MOST_PARTS = 3;
/** 이보다 오래된 소식은 새 소식이 아니에요. */
const STALE_DAYS = 21;
/** 결혼식이나 시험처럼 날이 정해진 일은, 지나고 이만큼은 어떻게 됐는지 이야기해요. */
const DAYS_STILL_TALKED_ABOUT = 14;
/** 보여 줄 기억의 수. 오래갈 일과 지나갈 일을 따로 세요. */
export interface Most {
  lasting: number;
  passing: number;
}
// 기억이 많을수록 첫마디가 늦고 상관없는 이야기까지 꺼내요. 최근 것만 보여 주면 예전에 들은 고향이나 가족을
// 잊어서, 오래갈 일은 넉넉히 보여 줘요.
const MOST_ABOUT_PERSON: Most = { lasting: 200, passing: 25 };
const MOST_ABOUT_OTHERS: Most = { lasting: 12, passing: 4 };
const MOST_ABOUT_SELF: Most = { lasting: 40, passing: 5 };

export function brief(facts: Facts): string {
  const { friend, person } = facts;
  return [
    friend.card,
    thisCall(facts),
    myNews(facts),
    alreadyTold(facts),
    whatYouRemember(facts),
    `Talking with ${person.goesBy}\n${mannerFor(facts.level, person.goesBy)}`,
    waysToSayIt(facts),
  ]
    .filter(Boolean)
    .join("\n\n");
}

type Remembered = Pick<
  Facts,
  "group" | "person" | "others" | "otherFriend" | "otherStories" | "memories" | "history" | "now"
>;

/** 지금까지 나눈 통화에서 친구에게 남은 것이에요. */
export function whatYouRemember(facts: Remembered, mostAboutPerson = MOST_ABOUT_PERSON): string {
  return [saidAboutMyself(facts), whatTheyTold(facts, mostAboutPerson), peopleYouBothKnow(facts)]
    .filter(Boolean)
    .join("\n\n");
}

function thisCall(facts: Facts): string {
  const { group, person, caller, now, reason, history } = facts;
  const { timezone } = group;
  const name = person.goesBy;
  const { lastTalkedAt, timesTalked, missed } = history;
  const triedAt = missed && spokenAgo(missed.at, now, timezone);
  const howItWent = missed?.wasPickedUp
    ? "but you two barely got to talk"
    : `but ${name} didn't pick up`;
  const lines = [`It's ${spokenNow(now, timezone)}, in ${placeOf(timezone)}.`];
  if (caller === "friend") {
    lines.push(`You're calling ${name}.`);
    if (triedAt) lines.push(`You also tried ${triedAt}, ${howItWent}.`);
  } else if (triedAt) {
    lines.push(`${name} is calling you back. You called ${triedAt}, ${howItWent}.`);
  } else {
    lines.push(`${name} is calling you.`);
  }
  const why = caller === "friend" ? reason : missed?.reason;
  if (why) lines.push(`What it's about: ${why}`, "Get to it early, in your own words.");
  lines.push(
    lastTalkedAt
      ? `You two have talked on the phone ${times(timesTalked)}, last time ${spokenAgo(lastTalkedAt, now, timezone)}.`
      : firstTalk(facts),
  );
  return `This call\n${lines.join("\n")}`;
}

function firstTalk(facts: Facts): string {
  if (alreadyKnow(facts)) {
    const known = "You two already know each other, but you've never talked on the phone before";
    return facts.caller === "friend" ? `${known}, so say who's calling.` : `${known}.`;
  }
  const first =
    "This is the first time you two are talking, so say who you are and get to know each other a little.";
  const friend = facts.otherFriend?.name ?? "A friend you both know";
  const knowsSomething = whatTheyTold(facts, MOST_ABOUT_PERSON) !== "";
  if (knowsSomething) return `${first} ${friend} gave you the number.`;
  // 아무것도 듣지 못했다는 본보기가 없으면, 번호를 준 친구에게 이것저것 들은 척해요.
  return `${first} ${friend} gave you the number and left out the rest: "${friend} gave me your number, but didn't tell me a thing about you."`;
}

/** 카드에 이 사람이 나오면, 통화한 적이 없어도 원래 아는 사이예요. */
function alreadyKnow({ friend, person }: Facts): boolean {
  // 이름에는 영어 글자, 빈칸, .'-만 들어가요.
  const name = person.goesBy.replaceAll(".", "\\.");
  return new RegExp(`(?<![\\p{L}-])${name}(?![\\p{L}-])`, "u").test(friend.card);
}

/** 이번에 꺼낼 만한, 아직 하지 않은 이야기예요. */
function freshStories({ group, stories, now }: Facts): Story[] {
  const today = localDate(now, group.timezone);
  const isFresh = ({ parts }: Story) => {
    const last = parts.at(-1);
    return last && !last.isTold && daysBetween(last.since, today) <= STALE_DAYS;
  };
  return stories.filter(isFresh).slice(0, MOST_STORIES);
}

function myNews(facts: Facts): string {
  const { group, person, now } = facts;
  const today = localDate(now, group.timezone);
  const news = freshStories(facts).map(({ topic, parts }) => {
    const lines = parts.slice(-MOST_PARTS).map(({ since, what, isTold }) => {
      const known = isTold ? ` (${person.goesBy} knows this part.)` : "";
      return `  - ${spokenDate(since, today)}: ${linesOf(what)}${known}`;
    });
    return [`- ${topic}`, ...lines].join("\n");
  });
  if (news.length === 0) return "";
  return `What's going on with you, in your own words. Bring it up when it fits or things go quiet, and tell it one line at a time\n${news.join("\n")}`;
}

function alreadyTold(facts: Facts): string {
  const { group, person, stories, now } = facts;
  const today = localDate(now, group.timezone);
  const fresh = freshStories(facts);
  const spoken = ({ since, what }: News) => `${spokenDate(since, today)}: "${what}"`;
  const lines = stories
    .filter((story) => !fresh.includes(story))
    .flatMap(({ parts }) => {
      const told = parts.findLast(({ isTold }) => isTold);
      const last = parts.at(-1);
      if (!told || !last) return [];
      // 상대가 뒤늦게 물으면, 말해 준 데까지만 아는 친구는 그 뒤를 지어내요.
      const rest = last === told ? "" : ` What ${person.goesBy} hasn't heard yet, ${spoken(last)}`;
      return `- ${spoken(told)}${rest}`;
    })
    .slice(0, MOST_TOLD);
  if (lines.length === 0) return "";
  return `What you already told ${person.goesBy}. Only go back to it if ${person.goesBy} does\n${lines.join("\n")}`;
}

/** 한 덩어리로 주면 한꺼번에 다 말해 버려서, 한 번에 말할 만큼씩 나눠 줘요. */
function linesOf(what: string): string {
  return what
    .split(/(?<=[.!?]["”]?)\s+/)
    .map((line) => `"${line}"`)
    .join(" ");
}

function saidAboutMyself(facts: Remembered): string {
  const { group, person, memories, now } = facts;
  const today = localDate(now, group.timezone);
  const mine = memories.filter((memory) => memory.about === null && canHear(memory, person.id));
  const said = worthShowing(mine, MOST_ABOUT_SELF, today);
  if (said.length === 0) return "";
  return `Things you've told people about yourself\n${said.map((memory) => `- ${line(memory, today, facts)}`).join("\n")}`;
}

function whatTheyTold(facts: Remembered, most: Most): string {
  const { group, person, memories, now } = facts;
  const today = localDate(now, group.timezone);
  const mine = memories.filter(
    (memory) => memory.about === person.id && canHear(memory, person.id),
  );
  const known = [
    person.about,
    person.birthday ? `Birthday: ${birthdayOf(person.birthday, today)}` : "",
    ...worthShowing(mine, most, today).map((memory) => line(memory, today, facts)),
  ].filter(Boolean);
  if (known.length === 0) return "";
  return `What you know about ${person.goesBy}. It's only what a friend would know, so don't recite it, and ask what changed rather than what you already know\n${known.map((one) => `- ${one}`).join("\n")}`;
}

function peopleYouBothKnow(facts: Remembered): string {
  const { group, person, others, otherFriend, otherStories, memories, now } = facts;
  const today = localDate(now, group.timezone);
  const people = others.map(({ person: other, relationship }) => {
    const heard = memories.filter(
      (memory) => memory.about === other.id && canHear(memory, person.id),
    );
    const about = [
      relationship ? `${person.goesBy} and ${other.goesBy}: ${relationship}.` : "",
      other.about,
      ...worthShowing(heard, MOST_ABOUT_OTHERS, today).map((memory) => line(memory, today, facts)),
    ].filter(Boolean);
    return `- ${other.goesBy}. ${about.join(" ") || "You haven't heard anything about them lately."}`;
  });
  const latest = otherStories[0]?.parts.at(-1);
  if (otherFriend && latest) {
    people.push(
      `- ${otherFriend.name}. The last thing ${otherFriend.name} told you, ${spokenDate(latest.since, today)}: "${latest.what}"`,
    );
  }
  if (people.length === 0) return "";
  return `People you both know. They're all close friends, so you can talk about each other. If you don't know something, say so\n${people.join("\n")}`;
}

/** 최근에 안 것과, 아직 오지 않았거나 막 지난 날의 일이에요. 적은 순서는 그대로 둬요. */
function worthShowing(memories: Memory[], { lasting, passing }: Most, today: string): Memory[] {
  const shown = new Set([
    ...memories.filter(({ isLasting }) => isLasting).slice(-lasting),
    ...memories.filter(({ isLasting }) => !isLasting).slice(-passing),
    ...memories.filter(
      ({ happensOn }) => happensOn && daysBetween(happensOn, today) <= DAYS_STILL_TALKED_ABOUT,
    ),
  ]);
  return memories.filter((memory) => shown.has(memory));
}

/** 그 사이 지나간 일이면, 어떻게 됐는지 아직 모른다는 것까지 알려 줘요. */
function line(memory: Memory, today: string, facts: Remembered): string {
  const { person, others } = facts;
  const { about, toldBy, what, happensOn, isPrivate } = memory;
  const notes: string[] = [];
  // 본인이 아닌 사람에게 들었으면, 말해 준 사람에게 새 소식처럼 전하지 않게 알려 줘요.
  if (about && toldBy && toldBy !== about) {
    const teller = [person, ...others.map((other) => other.person)].find(({ id }) => id === toldBy);
    if (teller) notes.push(`${teller.goesBy} told you.`);
  }
  if (happensOn) {
    notes.push(`That ${happensOn < today ? "was" : "is"} ${spokenDate(happensOn, today)}.`);
    if (happensOn <= today && isUnheard(memory, facts)) {
      const isToday = happensOn === today;
      notes.push(isToday ? "It may not have happened yet." : "You haven't heard how it went.");
    }
  }
  if (isPrivate) notes.push("Nobody else knows this.");
  return notes.length > 0 ? `${what} (${notes.join(" ")})` : what;
}

/** 그날 뒤로 통화한 적이 있으면 이미 들었을 수 있어요. 들은 이야기를 또 묻는 것이 안 묻는 것보다 나빠요. */
function isUnheard(memory: Memory, { group, person, history }: Remembered): boolean {
  const { about, happensOn, learnedOn, isOver } = memory;
  if (about === null || isOver || happensOn === null || learnedOn >= happensOn) return false;
  const { lastTalkedAt } = history;
  const hasTalkedSince = lastTalkedAt && localDate(lastTalkedAt, group.timezone) > happensOn;
  return about !== person.id || !hasTalkedSince;
}

/** 한 번 말할 때 이만큼 말했으면 충분해요. 친구끼리 통화할 때 한 차례는 열네 낱말쯤이에요. */
export function enoughWordsFor(level: number): number {
  if (level < 1.5) return 6;
  if (level < 2.5) return 9;
  return level < 3.5 ? 13 : 20;
}

/** 수준이라는 말을 쓰면 친구가 선생님처럼 굴어서, 어떻게 말하면 통하는지만 적어요. */
export function mannerFor(level: number, name: string): string {
  return `${easeFor(level, name)}
- Say one thing at a time, in one or two sentences, and leave room. A longer story comes out a piece at a time.
- Keep the little words in, even in short sentences. "Did you sleep well?" and "The van broke down on Sunday," not "Sleep good?" or "Van broke down Sunday."
- Don't interview ${name}. Most of the time just react, or say something about yourself, and ${name} will take it from there.
- You two only have the phone. You can't meet up, come over, bring something, or text. If ${name} wants to, turn it into something you can do on the phone.
- What's written here is all you know about ${name}, the others, and your earlier talks. Don't make up anything they did or said.`;
}

function easeFor(level: number, name: string): string {
  if (level < 1.5) {
    return `English is hard work for ${name}, and ${name} is brave about it. Use the plainest words you know, and one short sentence at a time, but a real one: "I walked to work today." If ${name} doesn't get it, say it again in an easier way. When you ask something, make it easy to answer: "Do you like tea or coffee?"`;
  }
  if (level < 2.5) {
    return `${name} gets by in short, simple sentences. Keep yours short and plain too. If something doesn't land, say it a different way instead of explaining it.`;
  }
  if (level < 3.5) {
    return `${name} can chat about most everyday things. Use everyday words, without slang or long sentences. Get ${name} telling you the whole story: what happened, and then what.`;
  }
  return `Talk to ${name} the way you'd talk to any friend from home, idioms and all. Push back, joke around, and get ${name} to tell you what's behind an opinion.`;
}

function waysToSayIt({ phrases }: Facts): string {
  if (phrases.length === 0) return "";
  const lines = phrases.map(({ say, example }) => `- "${say}", as in "${example}"`);
  return `If it fits what you're already talking about, work one of these in, the way you'd say it anyway. Never more than one at a time, and skip any that don't fit\n${lines.join("\n")}`;
}

function times(count: number): string {
  if (count === 1) return "once";
  return count === 2 ? "twice" : `${count} times`;
}

function placeOf(timezone: string): string {
  return timezone.split("/").at(-1)?.replaceAll("_", " ") ?? timezone;
}

function birthdayOf(birthday: string, today: string): string {
  const thisYear = `${today.slice(0, 4)}${birthday.slice(4)}`;
  const next =
    thisYear >= today ? thisYear : `${Number(today.slice(0, 4)) + 1}${birthday.slice(4)}`;
  const isClose = daysBetween(today, next) <= 14;
  const [, month, day] = birthday.split("-");
  return isClose ? spokenDate(next, today) : `${Number(month)}/${Number(day)}`;
}
