import { type ClientHttp2Session, connect, constants } from "node:http2";
import type { Brain, Message } from "../conversation/parts.ts";

interface Model {
  id: string;
  hosts: string[];
}

// 모델과 서버를 이렇게 고른 이유는 docs/decisions/0006-language-model.md에 있어요.
const FIRST: Model = { id: "nvidia/nemotron-3-ultra-550b-a55b", hosts: ["kt/nvfp4"] };
const BACKUP: Model = { id: "z-ai/glm-5.2", hosts: ["baseten/us/fast", "coreweave/fp4"] };

/** 막히지 않고 느리기만 하면 OpenRouter는 예비로 넘어가지 않아요. 이만큼 늦으면 예비에도 물어봐요. */
const BACKUP_AFTER_MS = 700;
const TIMEOUT_MS = 6000;
/** 전화로 하는 말은 한두 문장이면 돼요. */
const MOST_TOKENS = 160;
/** 새로 연결하면 첫 글자가 0.3초 늦어요. 말이 오가지 않는 동안에도 연결을 살려 둬요. */
const KEEP_ALIVE_MS = 20_000;
const PONG_WITHIN_MS = 3000;

interface Chunk {
  choices?: { delta?: { content?: string } }[];
  error?: { message: string };
}

interface Answer {
  first: Promise<IteratorResult<string>>;
  rest: AsyncGenerator<string>;
  cancel(): void;
}

/** 친구의 답을 만들어요. 통화를 시작하기 전에 만들고, 끝나면 닫아요. */
export function createBrain(options: { apiKey: string; url?: string }): OpenRouter {
  return new OpenRouter(options.apiKey, options.url ?? "https://openrouter.ai");
}

export class OpenRouter implements Brain {
  private readonly apiKey: string;
  private readonly url: string;
  private readonly keepAlive: NodeJS.Timeout;
  private session: ClientHttp2Session;

  constructor(apiKey: string, url: string) {
    this.apiKey = apiKey;
    this.url = url;
    this.session = this.connect();
    this.keepAlive = setInterval(() => this.ping(), KEEP_ALIVE_MS);
  }

  /** 먼저 말을 꺼낸 모델의 답을 써요. */
  async *answer(messages: Message[], signal: AbortSignal): AsyncIterable<string> {
    const answers = [this.ask([FIRST, BACKUP], messages, signal)];
    const isLate = await Promise.race([
      answers[0]?.first.then(
        () => false,
        () => true,
      ),
      new Promise<boolean>((resolve) => setTimeout(resolve, BACKUP_AFTER_MS, true)),
    ]);
    if (isLate) answers.push(this.ask([BACKUP], messages, signal));
    const winner = await Promise.any(answers.map((answer) => answer.first.then(() => answer)));
    for (const answer of answers) if (answer !== winner) answer.cancel();
    yield (await winner.first).value;
    yield* winner.rest;
  }

  close(): void {
    clearInterval(this.keepAlive);
    this.session.close();
  }

  private ask(models: Model[], messages: Message[], signal: AbortSignal): Answer {
    const canceled = new AbortController();
    const rest = this.write(models, messages, AbortSignal.any([signal, canceled.signal]));
    return { first: rest.next(), rest, cancel: () => canceled.abort() };
  }

  private async *write(
    models: Model[],
    messages: Message[],
    signal: AbortSignal,
  ): AsyncGenerator<string> {
    const hosts = models.flatMap((model) => model.hosts);
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const request = this.connected().request(
      {
        ":method": "POST",
        ":path": "/api/v1/chat/completions",
        authorization: `Bearer ${this.apiKey}`,
        "content-type": "application/json",
      },
      { signal: AbortSignal.any([signal, timeout]) },
    );
    let status = 0;
    request.on("response", (headers) => {
      status = Number(headers[":status"]);
    });
    request.setEncoding("utf8");
    request.end(
      JSON.stringify({
        models: models.map((model) => model.id),
        messages,
        stream: true,
        max_tokens: MOST_TOKENS,
        reasoning: { enabled: false },
        provider: { order: hosts, only: hosts, data_collection: "deny", zdr: true },
      }),
    );
    let rest = "";
    let isEmpty = true;
    try {
      for await (const piece of request) {
        const lines = `${rest}${piece}`.split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) {
          const text = textIn(line);
          if (text) yield text;
          if (text) isEmpty = false;
        }
      }
    } finally {
      request.close(constants.NGHTTP2_CANCEL);
      if (timeout.aborted) this.session.destroy();
    }
    if (isEmpty) throw new Error(`OpenRouter가 답을 주지 않았어요. ${status} ${rest}`);
  }

  private connected(): ClientHttp2Session {
    if (this.session.closed || this.session.destroyed) this.session = this.connect();
    return this.session;
  }

  private connect(): ClientHttp2Session {
    const session = connect(this.url);
    // 연결이 끊기면 하던 요청이 실패하고, 다음 요청이 새로 연결해요.
    session.on("error", () => {});
    return session;
  }

  private ping(): void {
    const session = this.connected();
    const unanswered = setTimeout(() => session.destroy(), PONG_WITHIN_MS);
    session.ping(() => clearTimeout(unanswered));
  }
}

function textIn(line: string): string {
  if (!line.startsWith("data: {")) return "";
  const { choices, error }: Chunk = JSON.parse(line.slice("data: ".length));
  if (error) throw new Error(error.message);
  return choices?.[0]?.delta?.content ?? "";
}
