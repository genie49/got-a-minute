// 시험 서버의 도구를 하나씩 불러요. 부른 것과 돌아온 것은 data/lab/host-<누구>.jsonl에 남아요.
//
//   node experiments/07-host-tools/use.ts <new|twoWeeks> <누구> instructions
//   node experiments/07-host-tools/use.ts <new|twoWeeks> <누구> tools
//   node experiments/07-host-tools/use.ts <new|twoWeeks> <누구> <도구 이름> '<입력 JSON>'
import { appendFile, readFile } from "node:fs/promises";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const LAB = new URL("../../data/lab/", import.meta.url);
const [group = "", who = "", what = "", input = "{}"] = process.argv.slice(2);
const keys = JSON.parse(await readFile(new URL("host-keys.json", LAB), "utf8"));
const client = new Client({ name: who, version: "1" });
await client.connect(
  new StreamableHTTPClientTransport(new URL("http://127.0.0.1:8787/mcp"), {
    requestInit: { headers: { authorization: `Bearer ${keys[group]}` } },
  }),
);
if (what === "instructions") console.log(client.getInstructions());
else if (what === "tools") {
  for (const { name, description, inputSchema, annotations } of (await client.listTools()).tools) {
    console.log(JSON.stringify({ name, description, inputSchema, annotations }, null, 1));
  }
} else {
  const { content, isError } = await client.callTool({ name: what, arguments: JSON.parse(input) });
  const text = (content as { text: string }[])[0]?.text ?? "";
  console.log(isError ? `안 됐어요: ${text}` : text);
  const line = JSON.stringify({ group, what, input: JSON.parse(input), isError, text });
  await appendFile(new URL(`host-${who}.jsonl`, LAB), `${line}\n`);
}
await client.close();
