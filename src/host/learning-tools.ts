import { z } from "zod";
import { callsIn } from "../calls/calls.ts";
import { fromLocalTime, localDate } from "../group/local-time.ts";
import {
  addExpression,
  covers,
  expressionsFor,
  retireExpression,
} from "../learning/expressions.ts";
import { GRADE_NAMES, gradeOf, gradeValue } from "../learning/level.ts";
import { type LevelPoint, levelHistory, noteLevel } from "../learning/level-clues.ts";
import { type Progress, progressOf, record, type Stage } from "../learning/progress.ts";
import { notYetSaid, toAsk } from "../learning/quiz.ts";
import { Refusal } from "../refusal.ts";
import { minutesBetween } from "./call-tools.ts";
import { expression, expressionNamed, labelOf, person, personNamed } from "./named.ts";
import { type Tool, tool } from "./tool.ts";

const RECENT_CALLS = 8;
const MOST_SHOWN = 12;
const RESULTS = ["recalled", "forgot", "knew"] as const;
export const LEVEL_UNKNOWN = "아직 몰라요. 물어보고 record_level로 남겨 주세요.";

export const learningTools: Tool[] = [
  tool({
    name: "get_learning",
    description: `사용자 한 명이 얼마나 늘었는지 봐요.
- level: 통화에서 한 말로 짐작한 말하기 수준. OPIc 등급 이름을 빌렸지만 실제 등급을 보장하지 않아요. could_be까지 함께 알려 주세요.
- talk_speed: 친구가 이 사람에게 말하는 빠르기. 100이 원래 빠르기예요. 잘 알아들으면 change_person으로 5씩 올려요.
- recent_calls: 통화마다 길이(minutes), 영어로 한 낱말 수(words), 말한 몫(share), 가장 길게 이어 한 말(longest), 한국어를 섞은 차례(korean_turns). 그날 이야기에 따라 크게 오르내리니 한 통끼리 견주지 말고 여러 통을 묶어서 봐요.
- quiz: 글로 떠올려 보게 할 표현. 통화한 날 저녁이나 다음 날 "이럴 때 영어로 뭐라고 했지?"처럼 뜻만 주고 물은 뒤, 답을 보여 주고 record_practice로 남겨요. 통화에서 들은 표현을 직접 쓰게 만드는 데 가장 도움이 돼요.
- expressions: 단계별 표현. waiting은 add_expressions로 넣었는데 아직 스스로 말하지 못한 것이고, 물어본 지 오래된 것이 앞에 와요. heard는 듣기만 한 것, helped는 친구를 따라 써 본 것, used는 스스로 쓴 것, settled는 여러 날 써서 몸에 밴 것이에요. own이 true면 이 사람에게만 섞는 말이에요. 통화에서 막혔거나 못 알아들은 말, 그리고 호스트가 이 사람 앞으로 넣은 말이에요.`,
    input: z.object({ person }),
    effect: "reads",
    async run({ person }, desk) {
      const { db, group } = desk;
      const who = await personNamed(desk, person);
      const day = (at: Date) => localDate(at, group.timezone);
      const history = await levelHistory(db, who.id);
      const progress = await progressOf(db, who);
      const calls = await callsIn(db, group.id, {
        personId: who.id,
        statuses: ["finished"],
        most: RECENT_CALLS,
      });
      const inStage = (stage: Stage) => progress.filter((one) => one.stage === stage);
      const listed = (stage: Stage) => ({
        count: inStage(stage).length,
        latest: inStage(stage)
          .toSorted((a, b) => (b.lastMetAt?.getTime() ?? 0) - (a.lastMetAt?.getTime() ?? 0))
          .slice(0, MOST_SHOWN)
          .map(({ expression, timesHeard, timesUsed }) => ({
            say: expression.say,
            meaning: expression.meaning,
            times_heard: timesHeard,
            times_used: timesUsed,
            ...(expression.personId ? { own: true } : {}),
          })),
      });
      return {
        person: labelOf(who),
        host_notes: who.hostNotes,
        talk_speed: who.talkSpeed,
        level: {
          ...levelLabel(history),
          based_on: history.length > 0 ? `${history.length}가지 실마리` : LEVEL_UNKNOWN,
          history: history.slice(-MOST_SHOWN).map((one) => ({
            on: day(one.at),
            from: one.from,
            level: gradeOf(one.level.value),
          })),
        },
        recent_calls: calls.flatMap(({ id, pickedUpAt, endedAt, review }) =>
          review && pickedUpAt && endedAt
            ? [
                {
                  call: id,
                  on: day(pickedUpAt),
                  minutes: minutesBetween(pickedUpAt, endedAt),
                  words: review.talk.words,
                  share: Math.round(review.talk.share * 100) / 100,
                  longest: review.talk.longest,
                  korean_turns: review.talk.koreanTurns,
                },
              ]
            : [],
        ),
        quiz: toAsk(progress, group.timezone).map((one) => ({
          ...cardOf(one),
          met_on: metOn(one, day),
        })),
        expressions: {
          waiting: notYetSaid(progress).map(({ expression }) => expression.say),
          heard: listed("heard"),
          helped: listed("helped"),
          used: listed("used"),
          settled: listed("settled"),
        },
      };
    },
  }),
  tool({
    name: "add_expressions",
    description:
      "통화에 섞을 표현을 넣어요. person을 적으면 그 사람에게만, 비우면 그룹 모두에게 섞여요. 채팅하다 막힌 말이나 시험에서 쓰고 싶은 표현을 넣으면 친구가 통화에서 자연스럽게 써요. 많이 넣어도 통화에서는 네 개까지만 함께 되풀이하고, 하나를 스스로 쓰게 되면 다음 것이 들어와요. 기본 목록이나 그룹 모두의 표현에 벌써 있으면 already_there로 알려 주고 그대로 둬요. 그 표현이 곧 나오게 하려면 plan_call의 expressions에 적어요.",
    input: z.object({
      person: person.optional(),
      expressions: z
        .array(
          z.object({
            say: z
              .string()
              .min(1)
              .describe("다른 문장에도 쓸 수 있는 짧은 영어 표현. 바꿔 넣을 자리는 …로 적어요."),
            meaning: z.string().min(1).describe("한국어 뜻"),
            example: z.string().describe("이 표현이 든 자연스러운 영어 문장"),
            use_when: z.string().describe("언제 쓰는지 한국어로").optional(),
            level: z.int().min(1).max(4).describe("쉬우면 1, 어려우면 4. 비우면 2").optional(),
          }),
        )
        .min(1)
        .max(20),
    }),
    effect: "writes",
    async run({ person, expressions }, desk) {
      const { db, group } = desk;
      const personId = person === undefined ? null : (await personNamed(desk, person)).id;
      const known = await expressionsFor(db, { id: personId, groupId: group.id });
      const [added, alreadyThere]: [string[], string[]] = [[], []];
      for (const { use_when, ...rest } of expressions) {
        const same = known.filter((one) => covers(one, rest.say));
        const shared = same.find((one) => one.groupId === null || one.personId !== personId);
        if (shared) {
          alreadyThere.push(shared.say);
          continue;
        }
        const say = same[0]?.say ?? rest.say;
        known.push(
          await addExpression(db, group.id, { ...rest, say, personId, useWhen: use_when }),
        );
        added.push(say);
      }
      return { added, ...(alreadyThere.length > 0 ? { already_there: alreadyThere } : {}) };
    },
  }),
  tool({
    name: "remove_expression",
    description:
      "넣었던 표현이나 통화에서 저절로 생긴 막힌 말을 더는 섞지 않게 해요. person을 적으면 그 사람의 것을, 비우면 그룹 모두에게 넣은 것을 빼요. 배운 기록은 남아요.",
    input: z.object({ person: person.optional(), say: expression }),
    effect: "writes",
    async run({ person, say }, desk) {
      const { db, group } = desk;
      const personId = person === undefined ? null : (await personNamed(desk, person)).id;
      const known = await expressionsFor(db, { id: personId, groupId: group.id });
      const found = expressionNamed(known, say);
      if (found.groupId === null) {
        throw new Refusal(
          "모두가 함께 쓰는 기본 표현이라 뺄 수 없어요.",
          "이미 아는 표현이면 record_practice에 knew로 남겨 주세요. 한 주 넘게 나오지 않고, 갈수록 더 뜸해져요.",
        );
      }
      if (found.personId !== personId) {
        throw new Refusal(
          "그룹 모두에게 넣은 표현이라 한 사람에게서만 뺄 수 없어요.",
          "모두에게서 빼려면 person을 비우고 다시 불러 주세요.",
        );
      }
      await retireExpression(db, found.id);
      return `${found.say}: 이제 섞지 않아요.`;
    },
  }),
  tool({
    name: "record_practice",
    description:
      "글로 표현을 떠올려 보게 한 결과를 남겨요. 답을 보여 주기 전에 떠올렸으면 recalled, 못 떠올렸으면 forgot, 배우기 전부터 알던 말이면 knew예요. ask_again_on이 되면 quiz에 다시 나오고, null이면 통화에서 더 들려줘요.",
    input: z.object({
      person,
      results: z
        .array(z.object({ say: expression, result: z.enum(RESULTS) }))
        .min(1)
        .max(20),
    }),
    effect: "writes",
    async run({ person, results }, desk) {
      const who = await personNamed(desk, person);
      const known = (await progressOf(desk.db, who)).map(({ expression }) => expression);
      const found = results.map(({ say, result }) => ({
        expressionId: expressionNamed(known, say).id,
        what: result,
      }));
      for (const one of found) await record(desk.db, { ...one, personId: who.id });
      const after = await progressOf(desk.db, who);
      return found.map(({ expressionId }) => {
        const one = after.find(({ expression }) => expression.id === expressionId);
        const due = one?.schedule?.due;
        const next = due ? localDate(due, desk.group.timezone) : null;
        return { say: one?.expression.say, stage: one?.stage, ask_again_on: next };
      });
    },
  }),
  tool({
    name: "record_level",
    description:
      "말하기 수준을 알 수 있는 것을 남겨요. 시험 등급이면 test, 본인이나 호스트의 짐작이면 guess예요. 통화 기록과 함께 셈해서 표현의 난이도와 친구가 말하는 방식을 맞춰요. 하나만 믿고 확 바꾸지 않아서, 적은 등급과 돌아온 now가 다를 수 있어요. 잘못 적었으면 같은 from과 on으로 다시 적어요. 처음 넣은 사용자에게는 꼭 물어봐 주세요.",
    input: z.object({
      person,
      from: z.enum(["test", "guess"]),
      grade: z
        .enum(GRADE_NAMES)
        .describe(
          "OPIc 등급 이름. IM1~3은 IM, 토익 스피킹의 Advanced는 AL로 적어요. 시험을 안 봤으면 이렇게 짐작해요. NH 낱말로 겨우, IL 짧은 문장으로 간단한 대화, IM 일상 이야기를 문장으로, IH 겪은 일을 자세히, AL 거의 막힘없이.",
        ),
      on: z.iso.date().describe("시험 본 날. 비우면 오늘").optional(),
    }),
    effect: "writes",
    async run({ person, from, grade, on }, desk) {
      const who = await personNamed(desk, person);
      const { timezone } = desk.group;
      const today = localDate(new Date(), timezone);
      const day = on ?? today;
      // 앞날로 남기면, 그때까지 하는 통화보다 나중에 잰 등급으로 셈해요.
      if (day > today) {
        throw new Refusal(
          "아직 오지 않은 날이에요.",
          "볼 시험이나 목표는 change_person의 host_notes에 적어 주세요.",
        );
      }
      const at = fromLocalTime(`${day}T12:00`, timezone);
      await noteLevel(desk.db, who.id, { from, value: gradeValue(grade), at });
      const history = await levelHistory(desk.db, who.id);
      return { person: labelOf(who), level: levelLabel(history) };
    },
  }),
];

/** 실제 등급은 셋 중 한 번쯤 이 범위도 벗어나요. 아는 것이 없으면 잰 값처럼 보이지 않게 비워 둬요. */
export function levelLabel(history: LevelPoint[]) {
  const level = history.at(-1)?.level;
  if (!level) return { now: null, could_be: null };
  const { value, give } = level;
  const [low, high] = [gradeOf(value - give), gradeOf(value + give)];
  return { now: gradeOf(value), could_be: low === high ? low : `${low}~${high}` };
}

function cardOf({ expression }: Progress) {
  const { say, meaning, useWhen, example } = expression;
  return { say, meaning, ...(useWhen ? { use_when: useWhen } : {}), example };
}

function metOn({ lastMetAt }: Progress, day: (at: Date) => string): string | null {
  return lastMetAt && day(lastMetAt);
}
