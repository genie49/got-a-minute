// 친구에게 주는 글을 한 군데씩 바꿔 가며 같은 사람들과 모의 통화를 해서 저장해요.
//
//   node --env-file=.env experiments/05-friend-talk/run.ts "지금 그대로"
import { mkdir, writeFile } from "node:fs/promises";
import { enoughWordsFor } from "../../src/calls/briefing.ts";
import { type Cues, type Phrase, prompted } from "../../src/calls/prompter.ts";
import type { Brain } from "../../src/conversation/parts.ts";
import type { Expression } from "../../src/learning/expressions.ts";
import { spentUsd } from "../lab/model.ts";
import { asBefore, firstRules, WHOLE_SENTENCES } from "./before.ts";
import { askingForThem, openings } from "./openings.ts";
import { LEARNERS, type Learner } from "./people.ts";
import { Scene } from "./scene.ts";
import { simulate, type Talk } from "./simulate.ts";

export const TALKS = new URL("../../data/lab/talk/", import.meta.url);

/** 모의 통화 하나와, 그때 친구가 받은 것이에요. */
export interface Call extends Talk {
  friend: string;
  learner: string;
  card: string;
  expressions: Expression[];
}

interface Arm {
  cardOf?: (name: string, card: string) => string;
  /** 실제 코드가 만든 글에서 바꿔 볼 곳 */
  rewrite?: (briefing: string, learner: Learner) => string;
  /** 통화 중에 모델에 알려 줄 것을 더해요. */
  minding?: (brain: Brain, phrases: Phrase[], level: number) => Brain;
  expressions: number;
  /** 사용자가 여러 번 들어 봐서 이제 쓸 수 있는 표현으로 쳐요. */
  isKnown?: boolean;
}

const EXCHANGES = 12;

/** 이름, 나이, 하는 일, 성격 한 줄만 적은 카드예요. */
const SHORT_CARDS: Record<string, string> = {
  Emma: `You are Emma Dahl, twenty-seven, from Duluth, Minnesota. You live in Seoul, where you draw stickers for a stationery company and sell bread at a bakery. You're warm and curious, and you exaggerate. You're on the phone with a friend. Victor, who runs a taco stand, is one of your closest friends.`,
  Victor: `You are Victor Morales, twenty-eight, from San Antonio, Texas. You live in Seoul, where you run a taco stand on weekends and drive a delivery van for a coffee roaster on weekdays. You're practical and your jokes are dry. You're on the phone with a friend. Emma, who draws for a living, is one of your closest friends.`,
};
const SHORT_RULES = `You understand Korean fine, but you always talk in English. If your friend slips into Korean, answer with the English for it as if nothing happened, and never say the Korean word back.

If they seriously want to know whether you're a real person, tell them in one easy sentence that you're an AI, and go on being their friend.

You say one or two short sentences and then leave room. A longer story comes out in pieces, and you wait for them to react.`;

const SILENT: Cues = {
  friend: "",
  others: [],
  phrases: [],
  enoughWords: Number.POSITIVE_INFINITY,
  minutesLeft: () => Number.POSITIVE_INFINITY,
};
/** 실제 통화에서 하는 귀띔 가운데 일부만 켜요. */
const cueing =
  (cues: (phrases: Phrase[], level: number) => Partial<Cues>): Arm["minding"] =>
  (brain, phrases, level) =>
    prompted(brain, { ...SILENT, ...cues(phrases, level) });
const inTurns = cueing(() => ({}));
const withPhrases = cueing((phrases) => ({ phrases }));
const everything = cueing((phrases, level) => ({ phrases, enoughWords: enoughWordsFor(level) }));
const before = (text: string, learner: Learner) => asBefore(text, learner);
const beforeAnd = (rules: string) => (text: string, learner: Learner) =>
  asBefore(text, learner).replace(
    new RegExp(`(Talking with ${learner.name}\\n[^]*?)(\\n\\n|$)`),
    (_, section, rest) => `${section}\n${rules.replaceAll("{name}", learner.name)}${rest}`,
  );

const ARMS: Record<string, Arm> = {
  "지금 그대로": { rewrite: before, expressions: 3 },
  "짧은 카드": {
    cardOf: (name) => `${SHORT_CARDS[name]}\n\n${SHORT_RULES}`,
    rewrite: before,
    expressions: 3,
  },
  "예시 대화 없이": {
    cardOf: (_, card) => withoutExamples(card),
    rewrite: before,
    expressions: 3,
  },
  "표현 없이": { rewrite: before, expressions: 0 },
  "표현 여섯 개": { rewrite: before, expressions: 6 },
  "묻지 말기": { rewrite: beforeAnd(firstRules("{name}")), expressions: 3 },
  "그때그때 알리기": {
    rewrite: beforeAnd(firstRules("{name}")),
    minding: inTurns,
    expressions: 3,
  },
  "온전한 문장": {
    rewrite: beforeAnd(`${firstRules("{name}")}\n${WHOLE_SENTENCES}`),
    minding: inTurns,
    expressions: 3,
  },
  "표현 셋을 그때그때": {
    rewrite: beforeAnd(firstRules("{name}")),
    minding: withPhrases,
    expressions: 3,
  },
  "표현 여덟을 그때그때": {
    rewrite: beforeAnd(firstRules("{name}")),
    minding: withPhrases,
    expressions: 8,
  },
  "새 글": { minding: inTurns, expressions: 3 },
  "새 글과 표현 여덟": { minding: withPhrases, expressions: 8 },
  /** 실제 통화에서 하는 그대로예요. */
  "짧게 끊기": { minding: everything, expressions: 8 },
  "아는 표현도 들려주기": { minding: everything, expressions: 8, isKnown: true },
  "아는 표현은 말할 틈 주기": {
    rewrite: askingForThem,
    minding: (brain, phrases, level) =>
      openings(prompted(brain, { ...SILENT, enoughWords: enoughWordsFor(level) }), phrases),
    expressions: 8,
    isKnown: true,
  },
};

/** "Them:"으로 시작하는 예시 대화를 빼요. */
function withoutExamples(card: string): string {
  return card
    .split("\n\n")
    .filter((part) => !part.startsWith("Them:"))
    .join("\n\n");
}

if (import.meta.main) {
  const [arm = "", sample = "0"] = process.argv.slice(2);
  const { cardOf, rewrite, minding, expressions, isKnown } = ARMS[arm] ?? {};
  if (expressions === undefined)
    throw new Error(`${Object.keys(ARMS).join(", ")} 가운데 하나예요.`);
  const what = `05 ${arm}`;
  const before = await spentUsd(what);
  const scene = await Scene.open();
  const setups = [];
  for (const learner of LEARNERS) {
    const picked = await scene.fitting(learner, expressions);
    for (const { name, card } of scene.friends) {
      const changed = cardOf?.(name, card);
      const usual = await scene.briefing(name, learner, { card: changed, expressions: picked });
      const briefing = rewrite?.(usual, learner) ?? usual;
      setups.push({ friend: name, learner, card: changed ?? card, briefing, expressions: picked });
    }
  }
  await scene.close();
  const calls = await Promise.all(
    setups.map(async ({ learner, briefing, ...rest }): Promise<Call> => {
      const { friend } = rest;
      const mind = minding && ((brain: Brain) => minding(brain, rest.expressions, learner.level));
      const knows = isKnown ? rest.expressions.map(({ say }) => say) : [];
      const options = {
        friend,
        briefing,
        learner,
        exchanges: EXCHANGES,
        what,
        knows,
        minding: mind,
      };
      return {
        ...rest,
        learner: learner.name,
        ...(await simulate({ ...options, sample: +sample })),
      };
    }),
  );
  await mkdir(TALKS, { recursive: true });
  await writeFile(new URL(`${arm}-${sample}.json`, TALKS), JSON.stringify(calls));
  console.log(`${arm}: ${calls.length}통, ${((await spentUsd(what)) - before).toFixed(3)}달러`);
  process.exit(0);
}
