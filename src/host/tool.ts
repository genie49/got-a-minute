import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import type { Switchboard } from "../calls/switchboard.ts";
import type { Database } from "../database/database.ts";
import type { Group } from "../group/groups.ts";
import { Refusal } from "../refusal.ts";

/** 도구를 부른 호스트의 그룹과, 도구가 일하는 데 필요한 것이에요. */
export interface Desk {
  db: Database;
  switchboard: Switchboard;
  group: Group;
}

export interface Tool<Input extends z.ZodObject = z.ZodObject> {
  name: string;
  description: string;
  input: Input;
  /** 호스트가 부르기 전에 사용자에게 물을지 정할 때 봐요. */
  effect: "reads" | "writes" | "erases" | "rings a phone";
  run(input: z.infer<Input>, desk: Desk): Promise<unknown>;
}

/** 입력의 모양을 보고 run이 받는 값의 타입을 알아내게 해요. */
export function tool<Input extends z.ZodObject>(definition: Tool<Input>): Tool {
  return definition as unknown as Tool;
}

export function offer(
  server: McpServer,
  { name, description, input, effect, run }: Tool,
  desk: Desk,
) {
  const annotations = {
    readOnlyHint: effect === "reads",
    destructiveHint: effect === "erases",
    openWorldHint: effect === "rings a phone",
  };
  server.registerTool(name, { description, inputSchema: input, annotations }, async (args) => {
    try {
      return answer(await run(args, desk));
    } catch (error) {
      if (error instanceof Refusal)
        return { ...answer(`${error.message} ${error.instead}`), isError: true };
      console.error(`${name} 도구가 실패했어요:`, error);
      return {
        ...answer("서버에 문제가 생겨서 하지 못했어요. 잠시 뒤에 다시 해 보세요."),
        isError: true,
      };
    }
  });
}

function answer(result: unknown) {
  const text = typeof result === "string" ? result : JSON.stringify(result, null, 1);
  return { content: [{ type: "text" as const, text }] };
}
