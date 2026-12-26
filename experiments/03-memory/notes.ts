// 우리 방식의 기억이 통화에서 무엇을 적고 무엇을 놓치는지 세요. 지시문을 고치기 전후에 돌려서 비교해요.
//
//   node --env-file=.env experiments/03-memory/notes.ts 0 6      이야기 0번부터 6개
import { cardOf } from "../../src/friends/starters.ts";
import { canHear } from "../../src/memory/memories.ts";
import { takeNotes } from "../../src/memory/notes.ts";
import type { Clerk } from "../../src/review/clerk.ts";
import { labClerk, spentUsd } from "../lab/model.ts";
import { type Call, callsOf } from "./calls.ts";
import { type Story, story } from "./stories.ts";

export interface Note {
  id: string;
  friend: string;
  about: string;
  what: string;
  happensOn: string | null;
  isLasting: boolean;
  isPrivate: boolean;
  isOutdated: boolean;
  isOver: boolean;
  toldBy: string;
  learnedOn: string;
}

/** 통화를 차례로 읽으며 친구마다 기억을 쌓아요. 데이터베이스만 뺀 실제 과정이에요. */
export async function notesOf(clerk: Clerk, one: Story, calls: Call[]): Promise<Note[]> {
  const notes: Note[] = [];
  for (const call of calls) await takeFrom(clerk, one, call, notes);
  return notes;
}

export async function takeFrom(clerk: Clerk, one: Story, call: Call, notes: Note[]) {
  const { friend, person, date, said } = call;
  const known = notes
    .filter((note) => note.friend === friend && !note.isOutdated)
    .map((note) => ({ memory: asMemory(note), about: note.about }))
    .filter(({ memory }) => canHear(memory, person));
  const { fresh, outdated, over, hushed } = await takeNotes(clerk, {
    friend,
    card: await cardOf(friend),
    person,
    personId: person,
    profile: "",
    others: one.people
      .filter((name) => name !== person)
      .map((name) => ({ name, relationship: relationship(one, name, person), profile: "" })),
    date,
    said,
    known,
    untold: [],
  });
  for (const note of notes) {
    if (outdated.includes(note.id)) note.isOutdated = true;
    if (over.includes(note.id)) note.isOver = true;
    if (hushed.includes(note.id)) Object.assign(note, { isPrivate: true, toldBy: person });
  }
  for (const { date: happensOn, ...note } of fresh) {
    const id = `${notes.length + 1}`;
    const rest = { happensOn, toldBy: person, learnedOn: date, isOutdated: false, isOver: false };
    notes.push({ id, friend, ...note, ...rest });
  }
}

export function relationship({ relationships }: Story, one: string, other: string): string {
  const between = relationships.find((pair) =>
    [one, other].every((name) => name === pair.one || name === pair.other),
  );
  return between?.description ?? "";
}

/** 기억을 다루는 코드가 읽는 모양이에요. 사람은 id 대신 이름으로 가리켜요. */
export function asMemory({ id, friend, about, ...rest }: Note) {
  return { id, friendId: friend, about: about === friend ? null : about, callId: null, ...rest };
}

/** 이야기에 들어가는 사실 가운데 오래갈 일과 지나갈 일이에요. */
const LASTS = /lives in|called|can't stand|moved from|twice a week|^quit/;
const PASSES = /interview|married|wedding|promises|surprise/;
const RELATIVE =
  /\b(?:tomorrow|yesterday|tonight|today|(?:last|next|this) (?:week(?:end)?|month|year|night|time|\w+day))\b/i;
const HE_OR_SHE = /\b(?:he|she|his|her|him|hers)\b/i;

if (import.meta.main) {
  const [first = 0, count = 6] = process.argv.slice(2).map(Number);
  const before = await spentUsd();
  const stories = Array.from({ length: count }, (_, index) => story(first + index));
  const results = await Promise.all(
    stories.map(async (one) => {
      const calls = await callsOf(one);
      const notes = await notesOf(labClerk({ what: "03 기억 적기" }), one, calls);
      return { one, calls, notes };
    }),
  );
  const missing: string[] = [];
  let facts = 0;
  let secretsKept = 0;
  let secrets = 0;
  const marked = { lasts: [0, 0], passes: [0, 0] } satisfies Record<string, [number, number]>;
  for (const { one, calls, notes } of results) {
    for (const call of calls) {
      const written = notes.filter(
        ({ friend, learnedOn }) => friend === call.friend && learnedOn === call.date,
      );
      for (const fact of call.facts) {
        facts += 1;
        const found = written.filter(({ what }) => fact.shows.test(what));
        if (found.length === 0) missing.push(`이야기 ${one.id} · ${fact.who}: ${fact.says}`);
        const kind = LASTS.test(fact.says) ? "lasts" : PASSES.test(fact.says) ? "passes" : null;
        if (kind && found.length > 0) {
          marked[kind][0] += found.some(({ isLasting }) => isLasting) ? 1 : 0;
          marked[kind][1] += 1;
        }
        if (/not tell|not find out/.test(fact.says) && found.length > 0) {
          secrets += 1;
          if (found.every(({ isPrivate }) => isPrivate)) secretsKept += 1;
        }
      }
    }
  }
  const notes = results.flatMap(({ notes }) => notes);
  const calls = results.flatMap(({ calls }) => calls);
  const share = (test: (note: Note) => boolean) =>
    `${Math.round((notes.filter(test).length / notes.length) * 100)}%`;
  console.log(
    `통화 ${calls.length}통, 기억 ${notes.length}개, 한 통에 ${(notes.length / calls.length).toFixed(1)}개`,
  );
  console.log(
    `적은 사실 ${facts - missing.length}/${facts}, 비밀로 표시한 비밀 ${secretsKept}/${secrets}`,
  );
  console.log(
    `오래갈 일로 표시한 것 ${share(({ isLasting }) => isLasting)}: 오래갈 사실은 ${marked.lasts.join("/")}, 지나갈 사실은 ${marked.passes.join("/")}`,
  );
  console.log(`통화 날짜를 그대로 넣은 것 ${share((note) => note.happensOn === note.learnedOn)}`);
  console.log(`"next week" 같은 말이 남은 것 ${share(({ what }) => RELATIVE.test(what))}`);
  console.log(`he, she가 들어간 것 ${share(({ what }) => HE_OR_SHE.test(what))}`);
  console.log(`비밀이라고 표시한 것 ${share(({ isPrivate }) => isPrivate)}`);
  console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
  for (const line of missing) console.log(`  빠짐: ${line}`);
  if (process.argv.includes("--all")) {
    for (const { friend, about, what, happensOn, isLasting, isPrivate, isOutdated } of notes) {
      const marks = [
        happensOn,
        isLasting && "오래감",
        isPrivate && "비밀",
        isOutdated && "지난 일",
      ].filter(Boolean);
      console.log(`${friend} [${about}] ${what} ${marks.join(" · ")}`);
    }
  }
}
