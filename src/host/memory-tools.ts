import { z } from "zod";
import { type Friend, friendsIn } from "../group/friends.ts";
import { localDate } from "../group/local-time.ts";
import { peopleIn } from "../group/people.ts";
import {
  canHear,
  changeMemory,
  confidantOf,
  forget,
  type Memory,
  memoriesOf,
  remember,
} from "../memory/memories.ts";
import { Refusal } from "../refusal.ts";
import { friend, friendNamed, labelOf, person, personNamed } from "./named.ts";
import { type Desk, type Tool, tool } from "./tool.ts";

const id = z.uuid().describe("list_memories에 나온 id");
const about = z
  .string()
  .describe("누구에 대한 일인지. 사용자 이름이나, 친구가 한 자기 이야기면 그 친구 이름");
const what = z
  .string()
  .min(1)
  .describe(
    "영어 한 문장에 한 가지 사실만 적어요. he, she 대신 이름을 쓰고, tomorrow 대신 on에 날짜를 적어요. 예: Minjun has a job interview at a design studio.",
  );
const on = z.iso.date().nullable().describe("그 일이 있거나 있을 날. YYYY-MM-DD");
const isLasting = z
  .boolean()
  .describe(
    "true면 통화가 많이 쌓여도 친구가 늘 떠올려요. 사는 곳, 가족, 못 먹는 음식처럼 일 년 뒤에도 그대로일 일이에요.",
  );
const onlyFor = person
  .nullable()
  .describe(
    "이 사람과 통화할 때만 친구가 이 일을 떠올려요. 본인이 숨기고 싶어 하는 일이면 본인을, 깜짝 파티 같은 비밀이면 말해 준 사람을 적어요. null이거나 비우면 누구와 통화하든 꺼낼 수 있어요.",
  );

export const memoryTools: Tool[] = [
  tool({
    name: "list_memories",
    description:
      "친구들이 기억하는 일을 봐요. 기억은 친구마다 따로 있고, friend를 비우면 두 친구 모두 봐요. 사용자에게 다른 사람의 근황을 전할 때는 to_tell에 그 사용자를 적어서 해도 되는 이야기만 봐요. only_for가 붙은 일은 그 사람에게만 이야기해요. told_by는 통화에서 말해 준 사람이에요.",
    input: z.object({
      friend: friend.optional(),
      about: about.optional(),
      to_tell: person.describe("이 사용자에게 이야기해도 되는 기억만 봐요.").optional(),
      text: z.string().describe("이 글이 들어간 기억만 봐요.").optional(),
      include_outdated: z
        .boolean()
        .describe(
          "바뀌었거나 틀린 것으로 드러난 기억도 함께 봐요. 바뀐 것 자체가 비밀일 수 있어서, to_tell을 적었으면 나오지 않아요.",
        )
        .optional(),
    }),
    effect: "reads",
    async run({ friend, about, to_tell, text, include_outdated }, desk) {
      const hearer = to_tell === undefined ? undefined : await personNamed(desk, to_tell);
      const shown = [];
      for (const one of await friendsNamed(desk, friend, about)) {
        const who = about === undefined ? undefined : await subjectNamed(desk, one, about);
        const withOutdated = include_outdated && !hearer;
        const all = await memoriesOf(desk.db, one.id, { withOutdated });
        const wanted = all.filter(
          (memory) =>
            (who === undefined || memory.about === who) &&
            (!hearer || canHear(memory, hearer.id)) &&
            (!text || memory.what.toLowerCase().includes(text.toLowerCase())),
        );
        shown.push(...wanted.map(await showing(desk, one)));
      }
      return shown;
    },
  }),
  tool({
    name: "add_memory",
    description:
      "친구에게 기억을 하나 넣어요. 다음 통화부터 친구가 알고 있어요. friend를 비우면 두 친구 모두에게 넣어요. 사실이 바뀌었거나 비슷한 기억이 여럿이면, 새로 적으면서 낡은 것들의 id를 replaces에 적어요.",
    input: z.object({
      friend: friend.optional(),
      about,
      what,
      on: on.optional(),
      lasting: isLasting
        .describe(`${isLasting.description} 적지 않으면 on이 없을 때 true예요.`)
        .optional(),
      only_for: onlyFor.optional(),
      replaces: z
        .array(id)
        .max(30)
        .describe(
          "이 기억이 대신할 낡은 기억들의 id. 친구는 이제 이것들을 떠올리지 않아요. friend를 비웠으면 두 친구의 것을 함께 적어도 돼요.",
        )
        .optional(),
    }),
    effect: "writes",
    async run(input, desk) {
      const { friend, about, what, on, lasting = !on, only_for, replaces = [] } = input;
      return desk.db.transaction(async (db) => {
        const inside = { ...desk, db };
        const friends = await friendsNamed(inside, friend, about);
        const added = [];
        const replaced = new Set<string>();
        for (const one of friends) {
          for (const old of replaces) {
            const retired = await changeMemory(db, one.id, old, { isOutdated: true });
            if (!retired) continue;
            if (retired.isPrivate && only_for === undefined) throw secretInside(retired);
            replaced.add(old);
          }
          const memory = await remember(db, one.id, {
            about: await subjectNamed(inside, one, about),
            what,
            happensOn: on,
            learnedOn: localDate(new Date(), desk.group.timezone),
            isLasting: lasting,
            ...(await secretFor(inside, only_for)),
          });
          added.push((await showing(inside, one))(memory));
        }
        const missing = replaces.filter((old) => !replaced.has(old));
        if (missing.length > 0) throw notFound(friends, missing);
        return added;
      });
    },
  }),
  tool({
    name: "change_memory",
    description:
      "친구의 기억을 고쳐요. 바꿀 것만 적어요. 사실이 바뀌었으면 고치지 말고 add_memory의 replaces로 새로 적어요.",
    input: z.object({
      friend,
      id,
      about: about.optional(),
      what: what.optional(),
      on: on.optional(),
      lasting: isLasting.optional(),
      only_for: onlyFor.optional(),
      outdated: z.boolean().describe("true면 친구가 더는 떠올리지 않아요.").optional(),
    }),
    effect: "writes",
    async run({ friend, id, about, what, on, lasting, only_for, outdated }, desk) {
      const found = await friendNamed(desk, friend);
      const changed = await changeMemory(desk.db, found.id, id, {
        about: about === undefined ? undefined : await subjectNamed(desk, found, about),
        what,
        happensOn: on,
        isLasting: lasting,
        isOutdated: outdated,
        ...(await secretFor(desk, only_for)),
      });
      if (!changed) throw notFound([found], [id]);
      return (await showing(desk, found))(changed);
    },
  }),
  tool({
    name: "remove_memory",
    description:
      "친구의 기억을 완전히 지워요. 사용자가 잊어 달라고 했거나 잘못 적힌 것일 때 써요. 바뀐 사실이면 add_memory의 replaces를 써요.",
    input: z.object({ friend, id }),
    effect: "erases",
    async run({ friend, id }, desk) {
      const found = await friendNamed(desk, friend);
      if (!(await forget(desk.db, found.id, id))) throw notFound([found], [id]);
      return "지웠어요.";
    },
  }),
];

/** 이름을 비우면 두 친구 모두예요. 친구가 한 자기 이야기는 그 친구만 기억해요. */
async function friendsNamed(desk: Desk, name?: string, about = ""): Promise<Friend[]> {
  if (name !== undefined) return [await friendNamed(desk, name)];
  const friends = await friendsIn(desk.db, desk.group.id);
  const itself = friends.filter((one) => isItself(one, about));
  return itself.length > 0 ? itself : friends;
}

/** 친구 자신의 이야기는 null이에요. */
async function subjectNamed(desk: Desk, friend: Friend, about: string): Promise<string | null> {
  return isItself(friend, about) ? null : (await personNamed(desk, about)).id;
}

function isItself(friend: Friend, about: string): boolean {
  return about.trim().toLowerCase() === friend.name.toLowerCase();
}

/** 비밀은 말해 준 사람에게만 보여서, 누구에게만 말할지 정하는 것은 누가 말해 줬는지 적는 것과 같아요. */
async function secretFor(desk: Desk, onlyFor: string | null | undefined) {
  if (onlyFor === undefined) return {};
  if (onlyFor === null) return { isPrivate: false };
  return { isPrivate: true, toldBy: (await personNamed(desk, onlyFor)).id };
}

/** 이 친구의 기억을 호스트가 읽기 좋게 적어요. */
export async function showing({ db, group }: Desk, friend: Friend) {
  const people = new Map((await peopleIn(db, group.id)).map((one) => [one.id, labelOf(one)]));
  return (memory: Memory) => ({
    friend: friend.name,
    id: memory.id,
    about: memory.about === null ? friend.name : people.get(memory.about),
    what: memory.what,
    on: memory.happensOn,
    lasting: memory.isLasting,
    ...(memory.isPrivate ? { only_for: people.get(confidantOf(memory) ?? "") ?? null } : {}),
    ...(memory.callId && memory.toldBy ? { told_by: people.get(memory.toldBy) } : {}),
    learned_on: memory.learnedOn,
    ...(memory.isOutdated ? { outdated: true } : {}),
  });
}

/** 비밀을 합치면서 누구에게만 말할지 적는 것을 잊으면 모두에게 열려요. */
function secretInside({ what }: Memory): Refusal {
  return new Refusal(
    `한 사람에게만 말하기로 한 일이 섞여 있어요: ${what}`,
    "새 기억도 그 사람에게만 말할지 only_for에 적어 주세요. 이제 누가 들어도 되면 null을 적어요.",
  );
}

function notFound(friends: Friend[], ids: string[]): Refusal {
  const names = friends.map(({ name }) => name).join(", ");
  return new Refusal(
    `${names}에게 그런 기억이 없어요: ${ids.join(", ")}`,
    "list_memories에 나온 id를 적어 주세요.",
  );
}
