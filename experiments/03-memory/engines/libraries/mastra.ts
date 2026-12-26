import { randomUUID } from "node:crypto";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { Memory } from "@mastra/memory";
import { ObservationalMemory } from "@mastra/memory/processors";
import { PostgresStore } from "@mastra/pg";
import type { Call } from "../../calls.ts";
import { type Engine, shelf, startedAt } from "../../engine.ts";
import type { Question, Story } from "../../stories.ts";

// Mastra Observational Memory(@mastra/memory 1.45.0)예요. 친구와 사람마다 이어지는 대화 하나예요.
process.env.MASTRA_TELEMETRY_DISABLED = "1";
const MODEL = "http://127.0.0.1:8790/mastra/v1";
const DATABASE = "postgresql://memlab:memlab@127.0.0.1:55440/mastra";

export class Mastra implements Engine {
  private readonly storage = new PostgresStore({ id: "memlab", connectionString: DATABASE });
  private readonly memory = new Memory({ storage: this.storage });
  private ready: Promise<ObservationalMemory> | undefined;
  private readonly opened = new Set<string>();

  async keep(one: Story, call: Call): Promise<void> {
    const om = await this.open();
    const resourceId = shelf(one, call.friend);
    const threadId = `${resourceId}:${call.person.toLowerCase()}`;
    if (!this.opened.has(threadId)) {
      this.opened.add(threadId);
      await om.clear(threadId, resourceId);
      await this.memory.deleteThread(threadId).catch(() => {});
      const title = `${call.friend} and ${call.person}`;
      await this.memory.createThread({ threadId, resourceId, title });
    }
    const start = startedAt(call).getTime();
    await this.memory.saveMessages({
      messages: call.said.map(({ who, text }, index) => ({
        id: randomUUID(),
        role: who === "friend" ? ("assistant" as const) : ("user" as const),
        createdAt: new Date(start + index * 6000),
        threadId,
        resourceId,
        content: {
          format: 2 as const,
          parts: [{ type: "text" as const, text }],
          content: text,
        },
      })),
    });
    await om.observe({ threadId, resourceId, force: true });
  }

  /** 기록은 말한 사람을 User라고 불러서, 누구와 한 통화인지 앞에 적어 줘요. */
  async all(one: Story, { friend }: Question): Promise<string> {
    const om = await this.open();
    const resourceId = shelf(one, friend);
    const parts = await Promise.all(
      one.people.map(async (name) => {
        const notes = await om.getObservations(`${resourceId}:${name.toLowerCase()}`, resourceId);
        return notes ? `Calls with ${name} (User is ${name}, Assistant is you)\n${notes}` : "";
      }),
    );
    return parts.filter(Boolean).join("\n\n");
  }

  private open(): Promise<ObservationalMemory> {
    this.ready ??= (async () => {
      await this.storage.init();
      const storage = this.storage.stores.memory;
      if (!storage) throw new Error("Mastra 저장소를 열지 못했어요.");
      const provider = createOpenAICompatible({ name: "lab", baseURL: MODEL, apiKey: "local" });
      return new ObservationalMemory({
        storage,
        memory: this.memory,
        model: provider.chatModel("friend"),
        observation: { bufferTokens: false, continuationHints: false },
      });
    })();
    return this.ready;
  }
}
