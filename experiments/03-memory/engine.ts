import type { Call } from "./calls.ts";
import type { Question, Story } from "./stories.ts";

/** 통화를 기억했다가 질문을 받으면 친구에게 보여 줄 글을 내주는 것이에요. */
export interface Engine {
  /** 통화가 끝날 때마다 차례로 불러요. 다 기억한 뒤에 끝나요. */
  keep(one: Story, call: Call): Promise<void>;
  /** 전화를 걸기 전에 아는 것을 모두 꺼내요. 무엇을 물을지는 몰라요. */
  all?(one: Story, question: Question): Promise<string>;
  /** 통화 중에 들은 말로 찾아요. */
  find?(one: Story, question: Question): Promise<string>;
  close?(): Promise<void>;
}

/** 통화는 모두 저녁 8시에 했어요. */
export function startedAt({ date }: Pick<Call, "date">): Date {
  return new Date(`${date}T20:00:00+09:00`);
}

/** 이야기와 친구마다 하나씩 두는 창고 이름이에요. 두 친구의 기억은 섞이지 않아야 해요. */
export function shelf({ id }: Story, friend: string): string {
  return `story${id}-${friend.toLowerCase()}`;
}

export function transcriptOf({ friend, person, said }: Call): string {
  return said.map(({ who, text }) => `${who === "friend" ? friend : person}: ${text}`).join("\n");
}
