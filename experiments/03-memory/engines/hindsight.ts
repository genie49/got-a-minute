import { setTimeout as sleep } from "node:timers/promises";
import type { Call } from "../calls.ts";
import { type Engine, shelf, startedAt, transcriptOf } from "../engine.ts";
import type { Question, Story } from "../stories.ts";
import { http } from "./http.ts";

// Hindsight 1.4.1이에요. 친구마다 bank를 하나씩 두고, 말해 준 사람은 태그로 남겨요.
const BANKS = "http://127.0.0.1:8888/v1/default/banks";

interface Fact {
  text: string;
  fact_type?: string;
  type?: string;
  occurred_start?: string | null;
  mentioned_at?: string | null;
}

export class Hindsight implements Engine {
  private readonly opened = new Set<string>();

  async keep(one: Story, call: Call): Promise<void> {
    const bank = this.bankOf(one, call.friend);
    if (!this.opened.has(bank)) {
      this.opened.add(bank);
      await http("DELETE", bank).catch(() => {});
      await http("PUT", bank, { name: shelf(one, call.friend) });
    }
    await http("POST", `${bank}/memories`, {
      items: [
        {
          content: transcriptOf(call),
          timestamp: startedAt(call).toISOString(),
          context: `Phone call between ${call.friend} and ${call.person}`,
          document_id: call.date,
          tags: [`told-by:${call.person.toLowerCase()}`],
        },
      ],
      async: false,
    });
    await this.settle(bank);
  }

  async find(one: Story, { friend, text }: Question): Promise<string> {
    const { results } = await http("POST", `${this.bankOf(one, friend)}/memories/recall`, {
      query: text,
      budget: "mid",
      max_tokens: 1024,
      prefer_observations: true,
      query_timestamp: startedAt({ date: one.askedOn }).toISOString(),
    });
    return linesOf(results);
  }

  async all(one: Story, { friend }: Question): Promise<string> {
    const { items } = await http("GET", `${this.bankOf(one, friend)}/memories/list?limit=500`);
    const beliefs = items.filter((item: Fact) => item.fact_type === "observation");
    return linesOf(beliefs.length > 0 ? beliefs : items);
  }

  /** 사실을 모아 믿음으로 바꾸는 일은 저장한 뒤에 따로 돌아요. */
  private async settle(bank: string): Promise<void> {
    for (let attempt = 0; attempt < 3600; attempt += 1) {
      const { operations } = await http("GET", `${bank}/operations?limit=20`);
      const isBusy = operations.some(({ status }: { status: string }) =>
        ["pending", "processing"].includes(status),
      );
      if (!isBusy) return;
      await sleep(500);
    }
    throw new Error("Hindsight가 30분 안에 정리를 마치지 못했어요.");
  }

  private bankOf(one: Story, friend: string): string {
    return `${BANKS}/${shelf(one, friend)}`;
  }
}

function linesOf(facts: Fact[]): string {
  return facts
    .map(({ text, occurred_start, mentioned_at }) => {
      const day = (occurred_start ?? mentioned_at)?.slice(0, 10);
      return `- ${text}${day ? ` (${day})` : ""}`;
    })
    .join("\n");
}
