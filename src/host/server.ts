import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { type AuthInfo, createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { loadSkills } from "@modelcontextprotocol/server/ext/skills/node";
import type { Database } from "../database/database.ts";
import { type Group, groupWithKey } from "../group/groups.ts";
import { numbersOf } from "../learning/numbers.ts";
import { callTools } from "./call-tools.ts";
import { friendTools } from "./friend-tools.ts";
import { groupTools } from "./group-tools.ts";
import { INSTRUCTIONS } from "./instructions.ts";
import { learningTools } from "./learning-tools.ts";
import { memoryTools } from "./memory-tools.ts";
import { overviewTool } from "./overview.ts";
import { type Desk, offer, type Tool } from "./tool.ts";

export const TOOLS: Tool[] = [
  overviewTool,
  ...callTools,
  ...learningTools,
  ...groupTools,
  ...friendTools,
  ...memoryTools,
];

/** 도구 설명만 봐서는 알 수 없는, 영어를 늘려 가는 방법이에요. 규칙에 어긋난 스킬이 있으면 서버가 켜지지 않아요. */
const SKILLS = await loadSkills(fileURLToPath(new URL("skills", import.meta.url)), {
  strict: true,
});

/** 도구 하나가 받는 글은 길어야 친구 몇 주 치의 이야기라서, 이보다 큰 요청은 읽지 않아요. */
const MOST_BYTES = 1024 * 1024;

/**
 * 누구나 보는 기록을 만드는 쪽이 통화의 숫자를 가져가는 주소예요. 뒤에는 전화 사업자가 통화에 붙인 이름이
 * 와요. 짐작할 수 없는 긴 이름이고, 돌려주는 것도 어차피 공개하는 숫자라 키를 받지 않아요.
 */
const NUMBERS = "/numbers/";

/** 호스트가 붙는 MCP 서버예요. 그룹의 API 키를 Bearer 토큰으로 보내면 그 그룹만 볼 수 있어요. */
export function createHostServer(desk: Omit<Desk, "group">): Server {
  const handler = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer(
        { name: "got-a-minute", version: "1.0.0" },
        { instructions: INSTRUCTIONS, extensions: [SKILLS] },
      );
      const group = authInfo?.extra?.group as Group;
      for (const tool of TOOLS) offer(server, tool, { ...desk, group });
      return server;
    },
    { onerror: (error) => console.error("MCP 요청을 처리하지 못했어요:", error.message) },
  );
  const answer = toNodeHandler(handler, { maxRequestBodySize: MOST_BYTES });

  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url ?? "/", "http://localhost");
      if (pathname === "/health") {
        await desk.db.query("select 1");
        reply(response, 200, { ok: true });
      } else if (pathname.startsWith(NUMBERS)) {
        const numbers = await numbersOf(desk.db, pathname.slice(NUMBERS.length));
        if (numbers) reply(response, 200, numbers);
        else reply(response, 404, { error: "그런 통화가 없거나 아직 되짚지 않았어요." });
      } else if (pathname === "/mcp") {
        const auth = await authOf(desk.db, request);
        if (auth) await answer(Object.assign(request, { auth }), response);
        else {
          response.setHeader("www-authenticate", "Bearer");
          reply(response, 401, { error: "그룹의 API 키를 Authorization: Bearer …로 보내 주세요." });
        }
      } else {
        reply(response, 404, { error: "없는 주소예요. MCP는 /mcp에 있어요." });
      }
    } catch (error) {
      console.error("요청을 처리하지 못했어요:", error);
      if (!response.headersSent) reply(response, 500, { error: "서버에 문제가 생겼어요." });
    }
  });
}

async function authOf(db: Database, request: IncomingMessage): Promise<AuthInfo | undefined> {
  const [, key] = request.headers.authorization?.match(/^Bearer (\S+)$/i) ?? [];
  const group = key && (await groupWithKey(db, key));
  if (!key || !group) return undefined;
  return { token: key, clientId: group.id, scopes: [], extra: { group } };
}

function reply(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}
