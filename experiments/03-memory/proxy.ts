// 기억 엔진들이 모델 대신 부르는 서버예요. 어떤 모델을 달라고 하든 통화에 쓰는 모델로 답하고, 쓴 돈을
// 엔진마다 나눠 적고, 한도를 넘기지 않아요. 엔진은 진짜 키를 볼 수 없어요.
//
//   node --env-file=.env experiments/03-memory/proxy.ts      http://127.0.0.1:8790/<엔진>/v1
import { createServer, type IncomingMessage } from "node:http";
import { text } from "node:stream/consumers";
import { embed, pass } from "../lab/model.ts";

const PORT = 8790;
const MOST_TOKENS = 8000;
/** 모델과 서버는 여기서 정해요. */
const OURS = [
  "model",
  "models",
  "provider",
  "reasoning",
  "reasoning_effort",
  "stream",
  "stream_options",
  "max_completion_tokens",
];

async function answer(engine: string, request: IncomingMessage) {
  const asked = JSON.parse(await text(request));
  const rest = Object.fromEntries(Object.entries(asked).filter(([key]) => !OURS.includes(key)));
  const wanted = asked.max_tokens ?? asked.max_completion_tokens ?? MOST_TOKENS;
  const { answer } = await pass(
    "friend",
    { ...rest, max_tokens: Math.min(wanted, MOST_TOKENS) },
    { what: `03 ${engine}` },
  );
  return { answer, isStream: Boolean(asked.stream) };
}

/** 엔진마다 임베딩을 부르는 모양이 달라요. Hindsight는 text-embeddings-inference 서버의 모양을 써요. */
async function vectors(engine: string, path: string, request: IncomingMessage) {
  const asked = JSON.parse(await text(request));
  const input = [asked.input ?? asked.inputs].flat();
  const found = await embed(input, `03 ${engine} 임베딩`);
  if (path === "embed") return found;
  // 공식 클라이언트는 따로 말하지 않으면 base64로 달라고 해요.
  const packed = (vector: number[]) =>
    asked.encoding_format === "base64"
      ? Buffer.from(new Float32Array(vector).buffer).toString("base64")
      : vector;
  const data = found.map((vector, index) => ({
    object: "embedding",
    index,
    embedding: packed(vector),
  }));
  return {
    object: "list",
    model: "BAAI/bge-m3",
    data,
    usage: { prompt_tokens: 0, total_tokens: 0 },
  };
}

createServer(async (request, response) => {
  const [, engine = "", ...path] = (request.url ?? "").split("/");
  const isChat = request.method === "POST" && path.join("/").endsWith("chat/completions");
  const reply = (status: number, body: unknown) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  };
  const last = path.at(-1) ?? "";
  if (last === "models") {
    reply(200, { object: "list", data: [{ id: "friend", object: "model" }] });
  } else if (last === "info" || last === "health") {
    reply(200, { model_id: "BAAI/bge-m3", max_client_batch_size: 128, max_input_length: 8192 });
  } else if (last === "embed" || last === "embeddings") {
    await vectors(engine, last, request).then(
      (found) => reply(200, found),
      (error) => reply(502, { error: { message: String(error) } }),
    );
  } else if (!isChat) {
    reply(404, { error: { message: `${request.method} ${request.url}` } });
  } else {
    try {
      const { answer: whole, isStream } = await answer(engine, request);
      if (!isStream) return reply(200, whole);
      const { message, finish_reason } = whole.choices?.[0] ?? {};
      const piece = {
        ...whole,
        object: "chat.completion.chunk",
        choices: [{ index: 0, delta: message, finish_reason }],
      };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end(`data: ${JSON.stringify(piece)}\n\ndata: [DONE]\n\n`);
    } catch (error) {
      console.error(engine, String(error));
      reply(502, { error: { message: String(error) } });
    }
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://127.0.0.1:${PORT}/<엔진>/v1`));
