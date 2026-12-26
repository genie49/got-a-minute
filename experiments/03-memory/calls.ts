import type { Said } from "../../src/conversation/turn.ts";
import { ask } from "../lab/model.ts";
import { linesIn } from "../lab/transcript.ts";
import type { Fact, PlannedCall, Story } from "./stories.ts";

export interface Call extends PlannedCall {
  said: Said[];
}

const MOST_REWRITES = 8;
const FEWEST_LINES = 16;

/** 사실 목록대로 통화를 지어 써요. 사실이 빠졌거나 다른 사람 이야기로 바뀐 통화는 다시 써요. */
export async function callsOf(story: Story): Promise<Call[]> {
  return Promise.all(story.calls.map((call, index) => write(story, call, index)));
}

async function write(story: Story, call: PlannedCall, index: number): Promise<Call> {
  for (let sample = 0; sample < MOST_REWRITES; sample += 1) {
    const { text } = await ask({
      role: "learner",
      what: "03 통화 짓기",
      temperature: 0.9,
      maxTokens: 1600,
      sample,
      messages: [{ role: "user", content: promptFor(story, call, index) }],
    });
    const said = linesIn(text, call.friend, call.person);
    if (said.length < FEWEST_LINES || !call.facts.every((fact) => isSaid(fact, said, call))) {
      continue;
    }
    if (await isRight(call, text)) return { ...call, said };
  }
  throw new Error(`이야기 ${story.id}의 ${index + 1}번째 통화에 사실이 다 들어가지 않아요.`);
}

/** 낱말만 나오고 뜻이 바뀐 통화를 걸러요. 이를테면 거북이 이름을 물어야 하는데 단군 신화 이야기를 해요. */
async function isRight({ facts }: PlannedCall, transcript: string): Promise<boolean> {
  const statements = facts.map(({ who, says }, index) => `${index + 1}. ${who} ${says}`);
  const { text } = await ask({
    role: "friend",
    what: "03 통화 짓기",
    temperature: 0,
    maxTokens: 60,
    messages: [
      {
        role: "user",
        content: `Read this phone call.\n\n${transcript}\n\nDoes the call clearly get across each of these, about the right person and in the right sense? Small differences in wording are fine.\n${statements.join("\n")}\n\nAnswer with one line per number, like "1. yes" or "1. no", and nothing else.`,
      },
    ],
  });
  return facts.every((_, index) => new RegExp(`\\b${index + 1}\\W+yes`, "i").test(text));
}

function isSaid({ who, shows }: Fact, said: Said[], { friend }: PlannedCall): boolean {
  const by = who === friend ? "friend" : "user";
  return shows.test(
    said
      .filter((line) => line.who === by)
      .map(({ text }) => text)
      .join("\n"),
  );
}

function promptFor(story: Story, call: PlannedCall, index: number): string {
  const { friend, person, date, facts } = call;
  const day = new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const others = story.people.filter((name) => name !== person).join(" and ");
  const small = ["the weather", "lunch", "a noisy bus", "a movie", "being tired", "a new café"];
  return `Write the transcript of a phone call between two friends, ${friend} (American, relaxed, one or two short sentences at a time) and ${person} (Korean, chatty, with decent but imperfect English: mostly whole sentences, some grammar slips, now and then a Korean word in 한글 when stuck). It's ${day}. They both know ${others}.

These things come up naturally, spread out over the call, each said by the person named:
${facts.map(({ who, says }) => `- ${who}: ${says}`).join("\n")}

Everything else is small talk about ${small[index % small.length]} and ${small[(index + 2) % small.length]}. Don't add any other news, plans, dates, names, homes, pets, or jobs about anybody, and don't mention anything that contradicts the list.

Write 26 to 36 lines. Each line starts with "${friend}:" or "${person}:". No stage directions, nothing else.`;
}
