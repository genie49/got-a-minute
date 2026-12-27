import { z } from "zod";
import { minutesUsed } from "../calls/allowance.ts";
import { callsIn } from "../calls/calls.ts";
import { FASTEST, SLOWEST } from "../calls/pace.ts";
import { isDuplicate } from "../database/database.ts";
import { friendsIn } from "../group/friends.ts";
import { changeGroup, type Group, isTimezone } from "../group/groups.ts";
import { localDate } from "../group/local-time.ts";
import {
  addPerson,
  changePerson,
  type Person,
  peopleIn,
  relate,
  relationshipsIn,
  removePerson,
} from "../group/people.ts";
import { renameInTexts } from "../group/rename.ts";
import { Refusal } from "../refusal.ts";
import { willNotRing } from "./call-tools.ts";
import { labelOf, person, personNamed, refuseSharedName, spokenName } from "./named.ts";
import { type Tool, tool } from "./tool.ts";

const name = z.string().min(1).describe("호스트와 사용자가 부르는 이름. 예: 민준");
const goesBy = spokenName.describe(
  "친구가 전화에서 부르는 이름. 영어 목소리가 읽으니 영어 글자로 적어요. 예: Minjun",
);
const phone = z.string().describe("휴대전화 번호. 예: 010-1234-5678");
const about = z
  .string()
  .describe(
    "누구나 알아도 되는 것을 영어로 적어요. 하는 일, 사는 곳, 좋아하는 것, he, she, they 가운데 무엇으로 부르는지. 두 친구가 다른 사용자와 통화할 때도 읽으니, 숨기고 싶은 일이나 꺼내지 말았으면 하는 이야기는 add_memory에 only_for로 적어요.",
  );
const birthday = z.iso.date().nullable().describe("YYYY-MM-DD");
const hostNotes = z
  .string()
  .describe(
    "호스트만 보는 메모. 이루고 싶은 것, 한가한 때, 피드백을 어떻게 받고 싶은지처럼 다음 대화에서도 알아야 할 것을 적어요. get_overview에 늘 나와요. 예: 3월에 OPIc IH. 평일은 7시 넘어야 한가함.",
  );
const talkSpeed = z
  .int()
  .min(SLOWEST)
  .max(FASTEST)
  .describe(
    "친구가 이 사람에게 말하는 빠르기. 100이 원래 빠르기로 1분에 175낱말쯤이고, 처음 값인 75는 130낱말쯤이에요. 못 알아듣겠다고 하면 낮추고, 잘 알아들으면 5씩 올려요. 통화 중에 본인이 slow down이나 천천히라고 해도 10씩 느려지고 그대로 남아요.",
  );
const noCalls = z
  .object({
    from: z.iso.date().describe("쉬는 첫날. 비우면 오늘").optional(),
    until: z.iso.date().nullable().describe("쉬는 마지막 날. 언제까지인지 정하지 않았으면 null"),
  })
  .nullable()
  .describe(
    "이 기간에는 친구가 먼저 걸지 않고, 예약해 둔 전화도 걸지 않아요. 그런 예약은 will_not_ring으로 알려 주니 옮기거나 취소해요. 지나면 저절로 풀려요. 본인이 걸면 받아요. 바로 풀려면 null",
  );
const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
  .describe("24시간으로 적은 시각. 예: 21:00");

export const groupTools: Tool[] = [
  tool({
    name: "get_group",
    description:
      "그룹의 설정, 사용자들의 정보와 서로의 관계, 두 친구를 자세히 봐요. 지금 할 일을 정할 때는 get_overview를 먼저 봐요.",
    input: z.object({}),
    effect: "reads",
    async run(_, { db, group }) {
      const people = await peopleIn(db, group.id);
      const relationships = await relationshipsIn(db, group.id);
      const friends = await friendsIn(db, group.id);
      return {
        group: { ...settingsOf(group), minutes_used_this_month: await minutesUsed(db, group) },
        people: people.map((one) => ({
          ...profileOf(one),
          relationships: Object.fromEntries(
            people.flatMap((other) => {
              const between = relationships.find(
                (pair) =>
                  one !== other &&
                  [pair.one, pair.other].every((id) => id === one.id || id === other.id),
              );
              return between ? [[labelOf(other), between.description]] : [];
            }),
          ),
        })),
        friends: friends.map(({ name, gender, phone }) => ({ name, gender, phone })),
      };
    },
  }),
  tool({
    name: "change_group",
    description:
      "그룹의 설정을 바꿔요. 모두에게 똑같이 적용돼요. 바꿀 것만 적어요. 한 사람만 바라는 때나 횟수는 change_person의 host_notes에 적고, 거기에 맞춰 예약해요. 시간을 좁히면 걸 수 없게 된 예약을 will_not_ring으로 알려 줘요. 요금이 걸린 시간 한도는 사용자가 원할 때만 바꿔요.",
    input: z.object({
      name: z.string().min(1).optional(),
      timezone: z.string().describe("예: Asia/Seoul").optional(),
      calls_from: time.describe("이 시각부터 전화를 걸어요.").optional(),
      calls_until: time.describe("이 시각 전까지만 걸어요.").optional(),
      calls_per_day: z.int().min(0).max(10).describe("한 사람에게 하루에 거는 횟수").optional(),
      call_minutes: z.int().min(1).max(30).describe("통화 한 번의 길이 한도(분)").optional(),
      monthly_minutes: z.int().min(0).describe("그룹이 한 달에 거는 시간 한도(분)").optional(),
    }),
    effect: "writes",
    async run(input, desk) {
      const { db, group } = desk;
      if (input.timezone !== undefined && !(await isTimezone(db, input.timezone))) {
        throw new Refusal(`모르는 시간대예요: ${input.timezone}`, "Asia/Seoul처럼 적어 주세요.");
      }
      const { calls_from = group.callsFrom, calls_until = group.callsUntil } = input;
      if (calls_from >= calls_until) {
        throw new Refusal(
          "calls_from은 calls_until보다 일러야 해요.",
          "자정을 넘기지 않게 적어 주세요.",
        );
      }
      const changed = await changeGroup(db, group.id, {
        name: input.name,
        timezone: input.timezone,
        callsFrom: input.calls_from,
        callsUntil: input.calls_until,
        callsPerDay: input.calls_per_day,
        callMinutes: input.call_minutes,
        monthlyMinutes: input.monthly_minutes,
      });
      return { ...settingsOf(changed), ...(await willNotRing({ ...desk, group: changed })) };
    },
  }),
  tool({
    name: "add_person",
    description:
      "그룹에 사용자를 넣어요. 넣고 나면 이 번호로 친구가 전화를 걸고, 이 번호에서 온 전화를 친구가 받아요. 이어서 set_relationship으로 다른 사용자와 어떤 사이인지, record_level로 영어 시험 등급이나 본인이 짐작한 수준을 남기면 첫 통화부터 잘 맞아요.",
    input: z.object({
      name,
      goes_by: goesBy,
      phone,
      about: about.optional(),
      birthday: birthday.optional(),
      host_notes: hostNotes.optional(),
      talk_speed: talkSpeed.optional(),
      no_calls: noCalls
        .describe(
          "친구가 먼저 걸지 않는 기간. 본인이 전화를 받겠다고 했는지 아직 모르면 until을 null로 적어서 막아 두고, 알게 되면 change_person으로 풀어요.",
        )
        .optional(),
    }),
    effect: "writes",
    async run({ goes_by, host_notes, talk_speed, no_calls, ...rest }, desk) {
      const { db, group } = desk;
      const names = {
        goesBy: goes_by,
        hostNotes: host_notes,
        talkSpeed: talk_speed,
        noCalls: restOf(no_calls, group),
      };
      await refuseSharedName(desk, { goesBy: goes_by, name: rest.name });
      const adding = addPerson(db, group.id, { ...rest, ...names });
      return profileOf(await adding.catch(refuseDuplicate));
    },
  }),
  tool({
    name: "change_person",
    description:
      "사용자의 정보를 바꾸거나 전화를 쉬게 해요. 바꿀 칸만 적어요. about과 host_notes는 통째로 새 글로 바뀌니 get_group으로 지금 글을 보고 이어서 적어요.",
    input: z.object({
      person,
      name: name.optional(),
      goes_by: goesBy.optional(),
      phone: phone.optional(),
      about: about.optional(),
      birthday: birthday.optional(),
      host_notes: hostNotes.optional(),
      talk_speed: talkSpeed.optional(),
      no_calls: noCalls.optional(),
    }),
    effect: "writes",
    async run({ person, goes_by, host_notes, talk_speed, no_calls, ...rest }, desk) {
      const { db, group } = desk;
      const names = {
        goesBy: goes_by,
        hostNotes: host_notes,
        talkSpeed: talk_speed,
        noCalls: restOf(no_calls, group),
      };
      const { id, goesBy: before } = await personNamed(desk, person);
      await refuseSharedName(desk, { id, goesBy: goes_by, name: rest.name });
      const changing = db.transaction(async (db) => {
        if (goes_by) await renameInTexts(db, group.id, before, goes_by);
        return changePerson(db, { id }, { ...rest, ...names });
      });
      const changed = await changing.catch(refuseDuplicate);
      return { ...profileOf(changed), ...(await willNotRing(desk, id)) };
    },
  }),
  tool({
    name: "remove_person",
    description:
      "사용자를 그룹에서 빼요. 통화 기록, 친구들의 기억, 학습 기록까지 모두 지워지고 되돌릴 수 없어요. 전화만 멈추려면 change_person의 no_calls를 써요.",
    input: z.object({ person }),
    effect: "erases",
    async run({ person }, desk) {
      const { db, group, switchboard } = desk;
      const found = await personNamed(desk, person);
      const statuses = ["ringing" as const, "talking" as const];
      const ongoing = await callsIn(db, group.id, { personId: found.id, statuses });
      for (const { id } of ongoing) switchboard.hangUp(id);
      await removePerson(db, found.id);
      return `${labelOf(found)}에 대한 것을 모두 지웠어요.`;
    },
  }),
  tool({
    name: "set_relationship",
    description:
      "사용자 두 명이 어떤 사이인지 적어요. 친구들이 이걸 알고 서로의 안부를 물어요. 이미 적었으면 새 글로 바꿔요.",
    input: z.object({
      one: person,
      other: person,
      description: z
        .string()
        .describe(
          "영어로 적어요. 예: college roommates, still have dinner every Friday. 빈 글이면 지워요.",
        ),
    }),
    effect: "writes",
    async run({ one, other, description }, desk) {
      const [a, b] = [await personNamed(desk, one), await personNamed(desk, other)];
      if (a.id === b.id) throw new Refusal("같은 사람이에요.", "서로 다른 두 사람을 적어 주세요.");
      await relate(desk.db, { one: a.id, other: b.id, description });
      return `${labelOf(a)}, ${labelOf(b)}: ${description || "(지웠어요)"}`;
    },
  }),
];

function restOf(rest: z.infer<typeof noCalls> | undefined, group: Group) {
  if (!rest) return rest;
  const { from = localDate(new Date(), group.timezone), until } = rest;
  if (until && until < from) {
    throw new Refusal("쉬는 마지막 날이 첫날보다 일러요.", "from과 until을 다시 봐 주세요.");
  }
  return { from, until };
}

function settingsOf(group: Group) {
  return {
    name: group.name,
    timezone: group.timezone,
    calls_from: group.callsFrom,
    calls_until: group.callsUntil,
    calls_per_day: group.callsPerDay,
    call_minutes: group.callMinutes,
    monthly_minutes: group.monthlyMinutes,
  };
}

function profileOf(one: Person) {
  return {
    name: one.name,
    goes_by: one.goesBy,
    phone: one.phone,
    about: one.about,
    birthday: one.birthday,
    host_notes: one.hostNotes,
    talk_speed: one.talkSpeed,
    no_calls: one.noCalls,
  };
}

function refuseDuplicate(error: unknown): never {
  if (!isDuplicate(error)) throw error;
  throw new Refusal(
    "번호나 goes_by가 같은 사람이 이미 있어요.",
    "그 사람을 고치려면 change_person을 쓰고, 다른 사람이면 goes_by를 다르게 적어 주세요.",
  );
}
