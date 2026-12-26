import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { json } from "node:stream/consumers";
import { type TestContext, test } from "node:test";
import { z } from "zod";
import { createClerk } from "./clerk.ts";

const form = {
  instructions: "Count the cats.",
  text: "I saw two cats.",
  shape: z.object({ cats: z.number() }),
};

/** 이 순서대로 답하는 가짜 OpenRouter를 켜요. */
async function start(t: TestContext, ...answers: string[]) {
  const asked: { temperature: number; max_tokens: number; provider: object }[] = [];
  const server = createServer(async (request, response) => {
    asked.push((await json(request)) as (typeof asked)[number]);
    const content = answers.shift();
    response.writeHead(content === undefined ? 503 : 200);
    response.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  await once(server.listen(0), "listening");
  t.after(() => server.close());
  const { port } = server.address() as AddressInfo;
  return { asked, clerk: createClerk({ apiKey: "example", url: `http://localhost:${port}` }) };
}

test("정해 둔 서버에만, 저장하지 않는 조건으로 묻고 모양에 맞는 답을 읽는다", async (t) => {
  const { asked, clerk } = await start(t, 'Sure! {"cats": 2} Done.');
  assert.deepEqual(await clerk.fill(form), { cats: 2 });
  assert.partialDeepStrictEqual(asked[0], {
    messages: [
      { role: "system", content: "Count the cats." },
      { role: "user", content: "I saw two cats." },
    ],
    provider: { only: ["kt/nvfp4", "baseten/us/fast", "coreweave/fp4"], zdr: true },
    response_format: { type: "json_schema" },
  });
});

test("쓰다 만 답이나 모양이 틀린 답이 오면 더 길게 조금 다르게 다시 묻고, 끝내 안 되면 알린다", async (t) => {
  const { asked, clerk } = await start(t, '{"cats": 2,      ', '{"dogs": 1}', '{"cats": 2}');
  assert.deepEqual(await clerk.fill(form), { cats: 2 });
  const [first, second, third] = asked;
  assert.ok(first && second && third);
  assert.equal(first.temperature, 0);
  assert.ok(first.temperature < second.temperature && second.temperature < third.temperature);
  assert.ok(first.max_tokens < second.max_tokens && second.max_tokens < third.max_tokens);
  await assert.rejects(clerk.fill(form), /정리하지 못했어요/);
});
