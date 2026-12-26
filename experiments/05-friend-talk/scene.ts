import { addCall, changeCall } from "../../src/calls/calls.ts";
import { prepare } from "../../src/calls/prepare.ts";
import type { Database } from "../../src/database/database.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { changeFriend, type Friend } from "../../src/group/friends.ts";
import { createGroup } from "../../src/group/groups.ts";
import { addPerson, type Person, relate } from "../../src/group/people.ts";
import { type Expression, expressionsFor, syncCatalogue } from "../../src/learning/expressions.ts";
import { addClue } from "../../src/learning/level-clues.ts";
import { weave } from "../../src/learning/woven.ts";
import { remember } from "../../src/memory/memories.ts";
import { seeded } from "../lab/statistics.ts";
import { LEARNERS, type Learner } from "./people.ts";

/** 브리핑에서 섞을 표현을 알려 주는 문단의 첫머리 */
const PHRASES = "\n\nIf it fits what you're already talking about";
const START = "2026-03-01";
const NOW = new Date("2026-03-10T19:30:00+09:00");

/** 친구들의 생활이 열흘째인 그룹이에요. 통화 준비는 실제 코드로 해요. */
export class Scene {
  readonly friends: Friend[];
  private readonly db: Database;
  private readonly people: Map<string, Person>;

  private constructor(db: Database, friends: Friend[], people: Map<string, Person>) {
    this.db = db;
    this.friends = friends;
    this.people = people;
  }

  static async open(): Promise<Scene> {
    const db = await pretendDatabase();
    await syncCatalogue(db);
    const { group } = await createGroup(db, "실험");
    const friends = await addStarterFriends(db, group.id, START);
    const people = new Map<string, Person>();
    for (const [index, { name, about, level }] of LEARNERS.entries()) {
      const phone = `010-0000-00${10 + index}`;
      const person = await addPerson(db, group.id, { name, goesBy: name, phone, about });
      await addClue(db, person.id, { from: "test", value: level, words: 0, at: NOW });
      people.set(name, person);
    }
    const [one, other] = [...people.values()];
    if (one && other) {
      await relate(db, { one: one.id, other: other.id, description: "college friends" });
    }
    return new Scene(db, friends, people);
  }

  /** 친구 이름으로 이 사람에게 거는 통화의 브리핑이에요. */
  async briefing(
    friendName: string,
    { name, reason }: Learner,
    { card, expressions }: { card?: string; expressions?: Expression[] } = {},
  ): Promise<string> {
    const [friend, person] = [this.friendNamed(friendName), this.personNamed(name)];
    if (card !== undefined) await changeFriend(this.db, friend, { card });
    const between = { friendId: friend.id, personId: person.id, direction: "to person" as const };
    const earlier = await addCall(this.db, { ...between, status: "finished" });
    const threeDaysAgo = new Date(NOW.getTime() - 3 * 86_400_000);
    const endedAt = new Date(threeDaysAgo.getTime() + 5 * 60_000);
    await changeCall(this.db, earlier.id, { pickedUpAt: threeDaysAgo, endedAt });
    const call = await addCall(this.db, { ...between, status: "finished", reason });
    if (expressions) {
      const ids = expressions.map(({ id }) => id);
      await weave(this.db, call.id, ids);
    }
    const { briefing } = await prepare(this.db, call, NOW);
    await this.db.query("delete from calls where id = any($1)", [[earlier.id, call.id]]);
    if (card !== undefined) await changeFriend(this.db, friend, { card: friend.card });
    // 정해 둔 표현이 없으면 준비하는 코드가 스스로 고르기 때문에, 표현 없이 해 볼 때는 그 문단을 빼요.
    return expressions?.length === 0 ? briefing.slice(0, briefing.indexOf(PHRASES)) : briefing;
  }

  /** 이 사람 수준에 맞는 표현을 늘 같은 순서로 골라요. 종류가 겹치지 않게 골라서 여러 이야기에 맞아요. */
  async fitting({ name, level }: Learner, count: number): Promise<Expression[]> {
    const all = await expressionsFor(this.db, this.personNamed(name));
    const near = all
      .filter((one) => Math.abs(one.level - (level + 0.25)) <= 1)
      .toSorted((one, other) => one.say.localeCompare(other.say));
    const random = seeded(name.length * 100 + name.charCodeAt(0));
    const shuffled = near
      .map((one) => ({ one, at: random() }))
      .toSorted((a, b) => a.at - b.at)
      .map(({ one }) => one);
    const kinds = new Set<string>();
    const varied = shuffled.filter(({ kind }) => !kinds.has(kind) && kinds.add(kind));
    return varied.slice(0, count);
  }

  async know(friendName: string, name: string, what: string): Promise<void> {
    const about = this.personNamed(name).id;
    const learnedOn = "2026-03-07";
    await remember(this.db, this.friendNamed(friendName).id, {
      about,
      what,
      learnedOn,
      toldBy: about,
    });
  }

  close(): Promise<void> {
    return this.db.close();
  }

  private friendNamed(name: string): Friend {
    const friend = this.friends.find((one) => one.name === name);
    if (!friend) throw new Error(`${name}이라는 친구가 없어요.`);
    return friend;
  }

  private personNamed(name: string): Person {
    const person = this.people.get(name);
    if (!person) throw new Error(`${name}이라는 사람이 없어요.`);
    return person;
  }
}
