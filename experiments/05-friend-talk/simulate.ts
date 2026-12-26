import type { Brain, Message } from "../../src/conversation/parts.ts";
import { callRules, isListening, PICKED_UP, withoutHangUp } from "../../src/conversation/signs.ts";
import type { Said } from "../../src/conversation/turn.ts";
import { ask } from "../lab/model.ts";
import { type Learner, learnerPrompt } from "./people.ts";

export interface Options {
  friend: string;
  /** 통화 직전에 친구에게 주는 글. 실제 코드가 만든 그대로예요. */
  briefing: string;
  learner: Learner;
  /** 오가는 횟수. 이만큼 지나면 사용자가 가야 한다고 해요. */
  exchanges: number;
  sample: number;
  what: string;
  /** 사용자가 이제 쓸 수 있는 표현 */
  knows?: string[];
  /** 통화 중에 모델에 알려 줄 것을 더해요. */
  minding?: (brain: Brain) => Brain;
}

const HAVE_TO_GO = "[You have to go now. Say so and say goodbye.]";

export interface Talk {
  said: Said[];
  /** 친구가 인사하고 스스로 끊었는지 */
  isHungUp: boolean;
}

/** 소리만 빼고 실제 통화와 같은 글을 친구 모델에게 보여 주며 주고받아요. */
export async function simulate(options: Options): Promise<Talk> {
  const { friend, briefing, learner, exchanges, sample, what, knows, minding } = options;
  const brain = minding?.(labBrain(sample, what)) ?? labBrain(sample, what);
  const said: Said[] = [
    { who: "note", text: PICKED_UP },
    { who: "user", text: "Hello?" },
  ];
  for (let turn = 0; turn < exchanges + 4; turn += 1) {
    const messages: Message[] = [
      { role: "system", content: `${briefing}\n\n${callRules(true)}` },
      ...asMessages(said, "friend"),
    ];
    let text = "";
    for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
    const isOver = withoutHangUp(text) !== text;
    if (!isListening(text)) said.push({ who: "friend", text: withoutHangUp(text).trim() });
    if (isOver) return { said, isHungUp: true };
    const isLate = turn >= exchanges;
    const { text: reply } = await ask({
      role: "learner",
      what,
      sample,
      temperature: 1,
      maxTokens: 160,
      messages: [
        { role: "system", content: learnerPrompt(learner, friend, knows) },
        ...asMessages(isLate ? [...said, { who: "friend", text: HAVE_TO_GO }] : said, "user"),
      ],
    });
    said.push({ who: "user", text: reply.replace(/^\w+:\s*/, "").trim() });
  }
  return { said, isHungUp: false };
}

export function labBrain(sample: number, what: string): Brain {
  return {
    async *answer(messages) {
      const options = { role: "friend", temperature: 1, maxTokens: 160 } as const;
      yield (await ask({ ...options, messages, sample, what })).text;
    },
  };
}

/** 말하는 쪽에서 보면 자기 말은 assistant, 상대 말은 user예요. */
function asMessages(said: Said[], me: "friend" | "user"): Message[] {
  const messages: Message[] = [];
  for (const { who, text } of said) {
    if (who === "note" && me === "user") continue;
    const role = who === me ? "assistant" : "user";
    const last = messages.at(-1);
    if (last?.role === role) last.content += `\n${text}`;
    else messages.push({ role, content: text });
  }
  // 어떤 모델은 첫 말이 상대 말이어야 받아요.
  if (messages[0]?.role === "assistant") messages.unshift({ role: "user", content: "(ringing)" });
  return messages;
}
