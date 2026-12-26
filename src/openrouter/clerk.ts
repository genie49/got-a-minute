import { z } from "zod";
import type { Clerk, Form } from "../review/clerk.ts";

// 통화에 쓰는 것과 같은 모델과 서버예요. 이유는 docs/decisions/0006-language-model.md에 있어요.
const MODELS = ["nvidia/nemotron-3-ultra-550b-a55b", "z-ai/glm-5.2"];
const HOSTS = ["kt/nvfp4", "baseten/us/fast", "coreweave/fp4"];
const TIMEOUT_MS = 90_000;
/**
 * 답은 길어야 천 토큰쯤이에요. 가끔 빈칸만 끝없이 써서, 넘치면 끊고 다시 물어요. 통화가 아주 길어서 정말 답이
 * 긴 것일 수도 있으니, 다시 물을 때마다 더 길게 받아요.
 */
export const mostTokensFor = (attempt: number) => 1500 * (attempt + 1);
const MOST_TRIES = 3;
/** 처음에는 0으로 물어요. 그대로 다시 물으면 똑같이 잘못된 답이 와서, 다시 물을 때마다 조금씩 올려요. */
export const temperatureFor = (attempt: number) => attempt * 0.3;

interface Completion {
  choices?: { message?: { content?: string } }[];
  error?: { message: string };
}

export function createClerk({ apiKey, url }: { apiKey: string; url?: string }): Clerk {
  const address = `${url ?? "https://openrouter.ai"}/api/v1/chat/completions`;
  return {
    async fill<Shape extends z.ZodType>(form: Form<Shape>) {
      let problem: unknown;
      for (let attempt = 0; attempt < MOST_TRIES; attempt += 1) {
        try {
          const response = await fetch(address, {
            method: "POST",
            headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
            body: JSON.stringify({
              models: MODELS,
              messages: messagesFor(form),
              max_tokens: mostTokensFor(attempt),
              temperature: temperatureFor(attempt),
              reasoning: { enabled: false },
              response_format: formatFor(form.shape),
              provider: { order: HOSTS, only: HOSTS, data_collection: "deny", zdr: true },
            }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
          });
          const { choices, error } = (await response.json()) as Completion;
          const text = choices?.[0]?.message?.content;
          if (!text) throw new Error(`${response.status} ${error?.message ?? "빈 답"}`);
          return form.shape.parse(jsonIn(text));
        } catch (error) {
          problem = error;
        }
      }
      throw new Error("통화를 정리하지 못했어요.", { cause: problem });
    },
  };
}

export function messagesFor({ instructions, text }: Form<z.ZodType>) {
  return [
    { role: "system" as const, content: instructions },
    { role: "user" as const, content: text },
  ];
}

export function formatFor(shape: z.ZodType) {
  const schema = z.toJSONSchema(shape);
  return { type: "json_schema", json_schema: { name: "form", strict: true, schema } };
}

/** 모양을 지키는 서버도 가끔 앞뒤에 말을 덧붙여요. */
export function jsonIn(text: string): unknown {
  return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
}
