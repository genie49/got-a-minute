import { type Call, callWithId, changeCall } from "../calls/calls.ts";
import { peopleOn } from "../calls/people.ts";
import type { Said } from "../conversation/turn.ts";
import type { Database } from "../database/database.ts";
import { markTold, storiesFor } from "../friends/news.ts";
import { localDate } from "../group/local-time.ts";
import { type Person, personWithId } from "../group/people.ts";
import {
  addExpression,
  covers,
  type Expression,
  expressionsFor,
  findIn,
} from "../learning/expressions.ts";
import { ENOUGH_WORDS, levelOf } from "../learning/level.ts";
import { addClue, levelNow } from "../learning/level-clues.ts";
import { isTooEasy, isTooHard } from "../learning/pick.ts";
import { type Evidence, record } from "../learning/progress.ts";
import { measure } from "../learning/speech.ts";
import { canHear, changeMemory, hush, memoriesOf, remember } from "../memory/memories.ts";
import { type Notes, takeNotes } from "../memory/notes.ts";
import type { Clerk } from "./clerk.ts";
import { type LanguageReview, type Phrase, reviewLanguage } from "./language.ts";

/** 통화 한 번을 되짚어 본 것이에요. 호스트가 사용자에게 피드백할 때 봐요. */
export interface Review extends Omit<LanguageReview, "misused"> {
  talk: Talk;
  /** 친구가 섞어서 들려준 표현 */
  heard: string[];
  /** 사용자가 쓴 표현 */
  used: { say: string; quote: string; isRight: boolean }[];
}

/** 누가 얼마나 말했는지예요. */
export interface Talk {
  /** 사용자가 영어로 한 낱말 수 */
  words: number;
  turns: number;
  /** 가장 길게 이어서 한 말의 낱말 수 */
  longest: number;
  /** 오간 말 가운데 사용자가 한 몫. 0에서 1 */
  share: number;
  /** 한국어가 섞인 차례 수 */
  koreanTurns: number;
  questions: number;
}

/** 사용자가 이만큼도 말하지 않은 통화는 되짚을 것이 없어요. */
const FEWEST_WORDS = 8;
const MOST_UNTOLD = 10;
const NOTHING: Omit<LanguageReview, "misused"> = { summary: "", stuck: [], missed: [], better: [] };

/** 끝난 통화를 되짚어서 친구의 기억, 사용자의 학습 기록, 피드백거리를 남겨요. */
export async function reviewCall(db: Database, clerk: Clerk, callId: string): Promise<Review> {
  const call = await callWithId(db, callId);
  const said = call.transcript ?? [];
  const person = await personWithId(db, call.personId);
  const at = call.endedAt ?? new Date();
  const talk = talkIn(said);
  if (countWords(turnsOf(said, "user")) < FEWEST_WORDS) {
    const review: Review = { ...NOTHING, talk, heard: [], used: [] };
    await changeCall(db, call.id, { review });
    return review;
  }

  const expressions = await expressionsFor(db, person);
  const heard = expressions.filter((one) => turnsWith(one, said, "friend").length > 0);
  const spoken = expressions.flatMap((one) => {
    const quotes = turnsWith(one, said, "user");
    return quotes[0] ? [{ one, quotes, id: one.id, say: one.say, quote: quotes[0] }] : [];
  });
  const about = await aboutCall(db, call);
  const [notes, language] = await Promise.all([
    takeNotes(clerk, { ...about.toRemember, said }),
    reviewLanguage(clerk, {
      friend: about.toRemember.friend,
      person: person.goesBy,
      said,
      used: spoken,
    }),
  ]);
  // 무슨 뜻이냐고 되물으면서 따라 한 말은 쓴 것이 아니에요.
  const used = spoken.flatMap(({ one, quotes, id, say }) => {
    const wasAsked = language.missed.some((asked) => findIn(one, `${asked.quote} ${asked.say}`));
    const quote = quotes[wasAsked ? 1 : 0];
    return quote ? [{ id, say, quote }] : [];
  });

  const misused = new Set(language.misused);
  const { misused: _, ...found } = language;
  const review: Review = {
    ...found,
    talk,
    heard: heard.map(({ say }) => say),
    used: used.map(({ id, say, quote }) => ({ say, quote, isRight: !misused.has(id) })),
  };
  return db.transaction(async (db) => {
    // 서버를 바꾸는 동안에는 두 서버가 같은 통화를 되짚을 수 있어요. 먼저 끝낸 쪽 것만 남겨요.
    const [done] = await db.query<Pick<Call, "review">>(
      "select review from calls where id = $1 for update",
      [call.id],
    );
    if (done?.review) return done.review;
    await keepNotes(db, call, notes, about);
    const evidence = [
      ...heard
        .filter(({ id }) => !used.some((one) => one.id === id))
        .map(({ id }) => ({ expressionId: id, what: "heard" as const })),
      ...used.map(({ id, quote }) => ({
        expressionId: id,
        what: misused.has(id) ? ("misused" as const) : ownOrHelped(said, id, expressions),
        quote,
      })),
      ...(await keepPhrases(db, person, language.stuck, "stuck")),
      ...(await keepPhrases(db, person, language.missed, "missed")),
    ];
    for (const one of evidence) {
      await record(db, { ...one, personId: person.id, callId: call.id }, at);
    }
    const speech = measure(await turnsSinceLastClue(db, person.id, at));
    if (speech && speech.words >= ENOUGH_WORDS) {
      const clue = { from: "call" as const, value: levelOf(speech), words: speech.words, at };
      await addClue(db, person.id, clue, call.id);
    }
    await changeCall(db, call.id, { review });
    return review;
  });
}

async function aboutCall(db: Database, call: Call) {
  const { group, friend, person, others } = await peopleOn(db, call);
  const nameOf = new Map<string | null, string>([
    [null, friend.name],
    [person.id, person.goesBy],
    ...others.map(({ person: { id, goesBy } }): [string, string] => [id, goesBy]),
  ]);
  const date = localDate(call.pickedUpAt ?? new Date(), group.timezone);
  const stories = await storiesFor(db, friend.id, person.id, date);
  const untold = stories.flatMap(({ parts }) => parts.filter(({ isTold }) => !isTold));
  const known = (await memoriesOf(db, friend.id)).filter((one) => canHear(one, person.id));
  return {
    idOf: new Map([...nameOf].map(([id, name]) => [name, id])),
    date,
    toRemember: {
      friend: friend.name,
      card: friend.card,
      person: person.goesBy,
      personId: person.id,
      profile: person.about,
      others: others.map((one) => ({
        name: one.person.goesBy,
        relationship: one.relationship,
        profile: one.person.about,
      })),
      date,
      known: known.map((memory) => ({ memory, about: nameOf.get(memory.about) ?? "" })),
      untold: untold.toSorted((a, b) => b.since.localeCompare(a.since)).slice(0, MOST_UNTOLD),
    },
  };
}

async function keepNotes(
  db: Database,
  { id: callId, friendId, personId }: Call,
  { fresh, outdated, over, hushed, told }: Notes,
  { idOf, date }: { idOf: Map<string, string | null>; date: string },
): Promise<void> {
  for (const { about, date: happensOn, ...note } of fresh) {
    const from = { toldBy: personId, callId, learnedOn: date };
    await remember(db, friendId, { ...note, ...from, about: idOf.get(about) ?? null, happensOn });
  }
  for (const id of outdated) await changeMemory(db, friendId, id, { isOutdated: true });
  for (const id of over) await changeMemory(db, friendId, id, { isOver: true });
  for (const id of hushed) await hush(db, id, personId);
  await markTold(db, told, personId, callId);
}

/**
 * 막혔거나 못 알아들은 말은 그 사람만의 표현이 돼서, 다음 통화에서 먼저 섞여요. 아는 말을 한국어로 했거나, 아직
 * 너무 어려운 말을 못 알아들은 것은 빼요. 하고 싶었던 말은 어려워도 남겨요.
 */
async function keepPhrases(
  db: Database,
  person: Person,
  phrases: Phrase[],
  what: "stuck" | "missed",
): Promise<Pick<Evidence, "expressionId" | "what" | "quote">[]> {
  const level = (await levelNow(db, person.id)).value;
  const known = await expressionsFor(db, person);
  const kept: Pick<Evidence, "expressionId" | "what" | "quote">[] = [];
  for (const { quote, isReusable, ...phrase } of phrases) {
    if (!isReusable || isTooEasy(phrase, level)) continue;
    if (what === "missed" && isTooHard(phrase, level)) continue;
    const { id } =
      known.find((one) => covers(one, phrase.say)) ??
      (await addExpression(db, person.groupId, { personId: person.id, ...phrase }));
    kept.push({ expressionId: id, what, quote });
  }
  return kept;
}

/** 말수가 적은 사람은 한 통화로 수준을 짐작할 수 없어서, 짐작할 만큼 쌓일 때까지 여러 통화를 모아요. */
async function turnsSinceLastClue(db: Database, personId: string, until: Date): Promise<string[]> {
  const calls = await db.query<{ transcript: Said[] }>(
    `select transcript from calls
     where person_id = $1 and status = 'finished' and transcript is not null
       and ended_at <= $2 and ended_at > coalesce((select max(at) from level_clues
         where person_id = $1 and "from" = 'call'), '-infinity')
     order by ended_at`,
    [personId, until],
  );
  return calls.flatMap(({ transcript }) => turnsOf(transcript, "user"));
}

/** 이번 통화에서 친구가 먼저 말한 표현이면 따라 쓴 것이고, 아니면 스스로 떠올린 것이에요. */
function ownOrHelped(said: Said[], id: string, expressions: Expression[]): "helped" | "used" {
  const expression = expressions.find((one) => one.id === id);
  if (!expression) return "used";
  const first = (who: Said["who"]) =>
    said.findIndex((line) => line.who === who && findIn(expression, line.text));
  const byFriend = first("friend");
  return byFriend >= 0 && byFriend < first("user") ? "helped" : "used";
}

function turnsWith(expression: Expression, said: Said[], who: "friend" | "user"): string[] {
  return turnsOf(said, who).filter((turn) => findIn(expression, turn));
}

/** 한 사람이 이어서 한 말을 한 차례로 묶어요. */
function turnsOf(said: Said[], who: "friend" | "user"): string[] {
  const turns: string[] = [];
  let last: Said["who"] | undefined;
  for (const line of said) {
    if (line.who === "note") continue;
    if (line.who === who && last === who) turns.push(`${turns.pop()} ${line.text}`);
    else if (line.who === who) turns.push(line.text);
    last = line.who;
  }
  return turns;
}

export function talkIn(said: Said[]): Talk {
  const turns = turnsOf(said, "user");
  const english = turns.map((turn) => turn.match(/[a-z][a-z'’-]*/gi)?.length ?? 0);
  const [mine, theirs] = [countWords(turns), countWords(turnsOf(said, "friend"))];
  return {
    words: english.reduce((sum, count) => sum + count, 0),
    turns: turns.length,
    longest: Math.max(0, ...english),
    share: mine + theirs > 0 ? mine / (mine + theirs) : 0,
    koreanTurns: turns.filter((turn) => /\p{Script=Hangul}/u.test(turn)).length,
    questions: turns.join(" ").split("?").length - 1,
  };
}

/** 어느 말로 했든 세요. */
function countWords(texts: string[]): number {
  return texts.join(" ").match(/[\p{L}\p{N}'’-]+/gu)?.length ?? 0;
}
