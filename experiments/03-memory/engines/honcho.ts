import { setTimeout as sleep } from "node:timers/promises";
import type { Call } from "../calls.ts";
import { type Engine, shelf, startedAt } from "../engine.ts";
import type { Question, Story } from "../stories.ts";
import { http } from "./http.ts";

// Honcho 3.10.0이에요. 친구마다 workspace를 하나씩 두고, 사람과 친구를 모두 지켜보게 해요.
const WORKSPACES = "http://127.0.0.1:8000/v3/workspaces";
/** 셋째 사람 이야기는 말해 준 사람 밑에 저장돼서, 사람마다 이만큼씩 찾아 모아요. */
const PER_PERSON = 6;

export class Honcho implements Engine {
  private readonly opened = new Set<string>();

  async keep(one: Story, call: Call): Promise<void> {
    const id = shelf(one, call.friend);
    const workspace = `${WORKSPACES}/${id}`;
    if (!this.opened.has(id)) {
      this.opened.add(id);
      await http("POST", WORKSPACES, { id });
      for (const name of [call.friend, ...one.people]) {
        await http("POST", `${workspace}/peers`, { id: name.toLowerCase() });
      }
    }
    const [friend, person] = [call.friend.toLowerCase(), call.person.toLowerCase()];
    const watched = { observe_me: true };
    const session = `${workspace}/sessions/${call.date}`;
    await http("POST", `${workspace}/sessions`, {
      id: call.date,
      peers: { [friend]: watched, [person]: watched },
    });
    const start = startedAt(call).getTime();
    await http("POST", `${session}/messages`, {
      messages: call.said.map(({ who, text }, index) => ({
        peer_id: who === "friend" ? friend : person,
        content: text,
        created_at: new Date(start + index * 6000).toISOString(),
      })),
    });
    await this.settle(workspace);
  }

  async find(one: Story, { friend, text }: Question): Promise<string> {
    const workspace = `${WORKSPACES}/${shelf(one, friend)}`;
    return this.gather(one, friend, (peer) =>
      http("POST", `${workspace}/conclusions/query`, {
        query: text,
        top_k: PER_PERSON,
        filters: { observer_id: peer, observed_id: peer },
      }),
    );
  }

  async all(one: Story, { friend }: Question): Promise<string> {
    const workspace = `${WORKSPACES}/${shelf(one, friend)}`;
    return this.gather(one, friend, (peer) =>
      http("POST", `${workspace}/conclusions/list?size=100`, {
        filters: { observer_id: peer, observed_id: peer },
      }),
    );
  }

  private async gather(
    one: Story,
    friend: string,
    // biome-ignore lint/suspicious/noExplicitAny: 찾기와 목록의 답 모양이 달라요.
    ask: (peer: string) => Promise<any>,
  ): Promise<string> {
    const parts = await Promise.all(
      [friend, ...one.people].map(async (name) => {
        const answer = await ask(name.toLowerCase());
        const found: { content: string; created_at: string }[] = answer.items ?? answer;
        return found.map(({ content }) => `- ${content}`);
      }),
    );
    return parts.flat().join("\n");
  }

  private async settle(workspace: string): Promise<void> {
    await sleep(300);
    for (let attempt = 0; attempt < 3600; attempt += 1) {
      const { pending_work_units: waiting, in_progress_work_units: working } = await http(
        "GET",
        `${workspace}/queue/status`,
      );
      if (waiting + working === 0) return;
      await sleep(500);
    }
    throw new Error("Honcho가 30분 안에 정리를 마치지 못했어요.");
  }
}
