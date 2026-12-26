import { z } from "zod";
import type { Call } from "../calls/calls.ts";
import { type Friend, friendsIn } from "../group/friends.ts";
import { type Person, peopleIn } from "../group/people.ts";
import { type Expression, isSameSay } from "../learning/expressions.ts";
import { Refusal } from "../refusal.ts";
import type { Desk } from "./tool.ts";

// 호스트는 사람과 친구를 이름으로 불러요. 다른 그룹의 것은 이름을 알아도 찾을 수 없어요.

export const person = z.string().describe("사용자. goes_by나 name으로 적어요.");
export const friend = z.string().describe("친구 이름. 예: Maisie");
/** 영어 목소리가 읽는 이름이에요. */
export const spokenName = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z .'-]*$/, "영어 글자로 적어 주세요.");
export const expression = z
  .string()
  .describe("표현. get_learning에 나온 say를 그대로 적어요. 예: I ended up …ing");

export async function personNamed({ db, group }: Desk, name: string): Promise<Person> {
  const people = await peopleIn(db, group.id);
  const [found, another] = people.filter((one) =>
    [one.goesBy, one.name, labelOf(one)].some((called) => isSame(called, name)),
  );
  if (found && !another) return found;
  if (found) {
    throw new Refusal(`이름이 ${name}인 사람이 둘 이상이에요.`, "goes_by로 적어 주세요.");
  }
  const names = people.map(labelOf).join(", ");
  throw new Refusal(
    `그룹에 없는 사람이에요: ${name}`,
    names ? `지금 있는 사람은 ${names}예요.` : "add_person으로 먼저 넣어 주세요.",
  );
}

export async function friendNamed({ db, group }: Desk, name: string): Promise<Friend> {
  const friends = await friendsIn(db, group.id);
  const found = friends.find((one) => isSame(one.name, name));
  if (found) return found;
  const names = friends.map((one) => one.name).join(", ");
  throw new Refusal(`그룹에 없는 친구예요: ${name}`, `지금 있는 친구는 ${names}예요.`);
}

/** 이름 하나가 둘을 가리키면 누구 이야기인지 알 수 없어요. 호스트만 보는 name끼리는 같아도 돼요. */
export async function refuseSharedName(
  { db, group }: Desk,
  { id, goesBy, name }: Partial<Pick<Person, "id" | "goesBy" | "name">>,
): Promise<void> {
  const friends = await friendsIn(db, group.id);
  const known = [
    ...(await peopleIn(db, group.id)),
    ...friends.map((friend) => ({ ...friend, goesBy: friend.name })),
  ];
  const taken = known
    .filter((one) => one.id !== id)
    .flatMap((one) => [
      ...(goesBy && [one.goesBy, one.name].some((called) => isSame(called, goesBy))
        ? [goesBy]
        : []),
      ...(name && isSame(one.goesBy, name) ? [name] : []),
    ]);
  if (taken.length === 0) return;
  throw new Refusal(
    `그룹에 이미 있는 이름이에요: ${taken[0]}`,
    "같은 사람이면 change_person으로 고치고, 다른 사람이면 성을 붙이는 것처럼 다르게 적어 주세요. 예: Minjun K",
  );
}

/** 문장부호나 …를 조금 다르게 적어도 찾아요. 본인이 막혔던 말, 그룹이 넣은 것, 기본 목록 순서로 봐요. */
export function expressionNamed(expressions: Expression[], say: string): Expression {
  const [found] = expressions
    .filter((one) => isSameSay(one.say, say))
    .toSorted((a, b) => rank(a) - rank(b));
  if (found) return found;
  throw new Refusal(
    `목록에 없는 표현이에요: ${say}`,
    "get_learning에 나온 say를 그대로 적거나, 새 표현이면 add_expressions로 먼저 넣어 주세요.",
  );
}

/** "Minjun (민준)"처럼 두 이름을 함께 보여 줘요. */
export function labelOf({ goesBy, name }: Pick<Person, "goesBy" | "name">): string {
  return isSame(goesBy, name) ? goesBy : `${goesBy} (${name})`;
}

export type WhoCalled = "friend" | "person";
export function whoCalled({ direction }: Pick<Call, "direction">): WhoCalled {
  return direction === "to person" ? "friend" : "person";
}

function rank({ personId, groupId }: Expression): number {
  if (personId) return 0;
  return groupId ? 1 : 2;
}

function isSame(one: string, other: string): boolean {
  return one.trim().toLowerCase() === other.trim().toLowerCase();
}
