import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Call } from "../../calls.ts";
import { type Engine, shelf, startedAt } from "../../engine.ts";
import type { Question, Story } from "../../stories.ts";

// Mem0 3.3.1이에요. agentId가 친구, userId가 말해 준 사람, runId가 통화예요.
// 불러오기 전에 꺼 두지 않으면 사용 기록을 밖으로 보내요.
process.env.MEM0_TELEMETRY = "false";
process.env.MEM0_DIR = join(tmpdir(), "memlab-mem0");
const { Memory } = await import("mem0ai/oss");

const MODEL = "http://127.0.0.1:8790/mem0/v1";
const EMBEDDINGS = MODEL;
const DATABASE = "postgresql://memlab:memlab@127.0.0.1:55440/mem0";

interface Found {
  results: { memory: string; metadata?: { date?: string } }[];
}

export class Mem0 implements Engine {
  private readonly memory = new Memory({
    llm: { provider: "openai", config: { apiKey: "local", baseURL: MODEL, model: "friend" } },
    embedder: {
      provider: "openai",
      config: { apiKey: "local", baseURL: EMBEDDINGS, model: "BAAI/bge-m3" },
    },
    vectorStore: {
      provider: "pgvector",
      config: {
        connectionString: DATABASE,
        collectionName: "memories",
        embeddingModelDims: 1024,
        dimension: 1024,
        hnsw: true,
      },
    },
    disableHistory: true,
  });
  private readonly opened = new Set<string>();

  async keep(one: Story, call: Call): Promise<void> {
    const agentId = shelf(one, call.friend);
    if (!this.opened.has(agentId)) {
      this.opened.add(agentId);
      await this.memory.deleteAll({ agentId });
    }
    // 이 라이브러리는 말한 사람의 이름을 읽지 않아서 글에 적어 줘요.
    const messages = call.said.map(({ who, text }) => ({
      role: who === "friend" ? "assistant" : "user",
      content: `${who === "friend" ? call.friend : call.person}: ${text}`,
    }));
    const when = `[Phone call on ${startedAt(call).toDateString()}]`;
    await this.memory.add([{ role: "user", content: when }, ...messages], {
      userId: call.person.toLowerCase(),
      agentId,
      runId: call.date,
      metadata: { date: call.date },
    });
  }

  async find(one: Story, { friend, text }: Question): Promise<string> {
    const filters = { agent_id: shelf(one, friend) };
    return linesOf(await this.memory.search(text, { filters, topK: 12 }));
  }

  async all(one: Story, { friend }: Question): Promise<string> {
    const filters = { agent_id: shelf(one, friend) };
    return linesOf(await this.memory.getAll({ filters, topK: 200 }));
  }
}

function linesOf(found: unknown): string {
  return (found as Found).results
    .map(({ memory, metadata }) => `- ${memory}${metadata?.date ? ` (${metadata.date})` : ""}`)
    .join("\n");
}
