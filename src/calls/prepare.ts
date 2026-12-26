import type { Database } from "../database/database.ts";
import { storiesFor } from "../friends/news.ts";
import { localDate } from "../group/local-time.ts";
import type { Person } from "../group/people.ts";
import type { Expression } from "../learning/expressions.ts";
import { levelNow } from "../learning/level-clues.ts";
import { pick } from "../learning/pick.ts";
import { progressOf } from "../learning/progress.ts";
import { weave, wovenIn } from "../learning/woven.ts";
import { memoriesOf } from "../memory/memories.ts";
import { brief, enoughWordsFor } from "./briefing.ts";
import { type Call, changeCall, historyOf } from "./calls.ts";
import { type PeopleOnCall, peopleOn } from "./people.ts";
import type { Phrase } from "./prompter.ts";

export interface Prepared extends PeopleOnCall {
  /** 친구 모델에 줄 글 */
  briefing: string;
  /** 이번 통화에 섞고 싶은 표현 */
  phrases: Phrase[];
  /** 친구가 한 번에 말할 만큼 */
  enoughWords: number;
}

/** 통화 직전에 친구가 알아야 할 것을 모아요. 무엇을 알려 줬는지 통화 기록에도 남겨요. */
export async function prepare(db: Database, call: Call, now = new Date()): Promise<Prepared> {
  const people = await peopleOn(db, call);
  const { group, friend, person, otherFriend } = people;
  const today = localDate(now, group.timezone);
  const { value: level } = await levelNow(db, person.id);
  const phrases = await expressionsFor(db, call, person, level, now);
  const briefing = brief({
    ...people,
    caller: call.direction === "to friend" ? "user" : "friend",
    now,
    reason: call.reason,
    history: await historyOf(db, call),
    stories: await storiesFor(db, friend.id, person.id, today),
    otherStories: otherFriend ? await storiesFor(db, otherFriend.id, person.id, today) : [],
    memories: await memoriesOf(db, friend.id),
    phrases,
    level,
  });
  await changeCall(db, call.id, { briefing });
  return { ...people, briefing, phrases, enoughWords: enoughWordsFor(level) };
}

/** 호스트가 정해 둔 표현이 있으면 그것을, 없으면 지금 만나면 좋은 것을 골라요. */
async function expressionsFor(
  db: Database,
  call: Call,
  person: Person,
  level: number,
  now: Date,
): Promise<Expression[]> {
  const progress = await progressOf(db, person);
  const chosen = await wovenIn(db, call.id);
  const left = progress.map(({ expression }) => expression).filter(({ id }) => chosen.has(id));
  if (left.length > 0) return left;
  const picked = pick(progress, { level, now });
  await weave(
    db,
    call.id,
    picked.map(({ id }) => id),
  );
  return picked;
}
