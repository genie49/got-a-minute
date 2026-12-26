import { readFile } from "node:fs/promises";
import type { Database } from "../database/database.ts";
import { addFriend, type Friend } from "../group/friends.ts";
import { daysAfter } from "../group/local-time.ts";
import { type NewNews, writeNews } from "./news.ts";

// 이름과 목소리를 이렇게 고른 이유는 docs/decisions/0004-friend-voices.md에 있어요.
const STARTERS = [
  { name: "Maisie", gender: "woman", voiceId: "QtY3JBOUKEB5xzrRfOKc" },
  { name: "Victor", gender: "man", voiceId: "ArXfhUVzPRAarfbwzkDv" },
] as const;

/** 새 그룹에 두 친구를 넣어요. 둘의 생활은 그날부터 시작해요. */
export async function addStarterFriends(
  db: Database,
  groupId: string,
  today: string,
): Promise<Friend[]> {
  const friends: Friend[] = [];
  for (const starter of STARTERS) {
    const card = await cardOf(starter.name);
    const friend = await addFriend(db, groupId, { ...starter, phone: null, card });
    for (const news of daysIn(await read(`${starter.name}-days`), today)) {
      await writeNews(db, friend.id, news);
    }
    friends.push(friend);
  }
  return friends;
}

/** 친구를 처음 만들 때 쓰는 캐릭터 카드예요. */
export function cardOf(name: string): Promise<string> {
  return read(name);
}

async function read(name: string): Promise<string> {
  const file = new URL(`./${name.toLowerCase()}.md`, import.meta.url);
  return (await readFile(file, "utf8")).trim();
}

/** "## 6 · cat stickers"는 시작하고 6일째에 생긴 고양이 스티커 소식이에요. */
function daysIn(markdown: string, today: string): NewNews[] {
  return [...markdown.matchAll(/^## (\d+) · (.+)\n+([\s\S]+?)(?=\n+## |$(?![\s\S]))/gm)].map(
    ([, day, topic = "", what = ""]) => ({
      topic,
      since: daysAfter(today, Number(day)),
      what: what.trim(),
    }),
  );
}
