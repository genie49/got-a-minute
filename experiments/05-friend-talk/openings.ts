import type { Cues } from "../../src/calls/prompter.ts";
import type { Brain, Message } from "../../src/conversation/parts.ts";
import { findIn } from "../../src/learning/expressions.ts";
import type { Learner } from "./people.ts";

// 여러 번 들은 표현은 친구가 또 말하는 대신, 사용자가 그 말로 대답할 만한 것을 묻게 해 봤어요. 사용자가 스스로
// 쓰는 수가 늘지 않아서 실제 코드에는 넣지 않았어요.

/** 브리핑의 표현 목록을 말할 틈을 만들라는 글로 바꿔요. */
export function askingForThem(briefing: string, { name }: Learner): string {
  return briefing.replaceAll(
    /^- ("[^"]+"), as in (".+")$/gm,
    `- Get ${name} talking about something where $1 would come up, as in $2`,
  );
}

/** 방금 묻지 않았을 때만, 그 표현으로 대답할 만한 것을 물으라고 알려 줘요. */
export function openings(brain: Brain, phrases: Cues["phrases"]): Brain {
  return {
    answer(messages, signal) {
      const note = noteFor(messages, phrases);
      const last = messages.at(-1);
      if (!note || !last || last.content.trimEnd().endsWith("]")) {
        return brain.answer(messages, signal);
      }
      const content = `${note}\n${last.content}`;
      return brain.answer([...messages.slice(0, -1), { ...last, content }], signal);
    },
  };
}

function noteFor(messages: Message[], phrases: Cues["phrases"]): string | undefined {
  const lines = messages.filter(({ role }) => role !== "system").map(({ content }) => content);
  const mine = messages.flatMap(({ role, content }) => (role === "assistant" ? [content] : []));
  const left = phrases.filter((phrase) => !lines.some((line) => findIn(phrase, line)));
  const isRecent = mine.slice(-3).some((line) => phrases.some((one) => findIn(one, line)));
  if (left.length === 0 || isRecent || mine.at(-1)?.includes("?")) return undefined;
  const list = left.map(({ say }) => `"${say}"`).join(", ");
  return `[If there's an opening, ask something they'd naturally answer with one of these: ${list}. Otherwise forget them.]`;
}
