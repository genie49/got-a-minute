import { readdir, readFile } from "node:fs/promises";

/**
 * NICT JLE Corpus 4.1이에요. 일본 사람 1,281명이 영어로 인터뷰한 글과 SST 등급이 있어요. (CC BY-SA 3.0)
 * https://alaginrc.nict.go.jp/nict_jle/index_E.html 에서 받아 LearnerOriginal 폴더를 여기에 둬요.
 */
const CORPUS = new URL("../../data/lab/nict_jle/LearnerOriginal/", import.meta.url);

export interface Interview {
  /** 1이 가장 낮고 9가 가장 높아요. */
  sst: number;
  /** 자유롭게 이야기한 부분에서 배우는 사람이 한 말이에요. 받아 적는 방법을 두 가지로 흉내 내요. */
  verbatim: string[];
  tidied: string[];
}

const NODDING = /^(?:(?:uh-?huh|u+h*m+|h*m+|okay|o k|yes|yeah|right|i see|really|oh|ah)\W*)+$/i;

export async function interviews(): Promise<Interview[]> {
  const names = (await readdir(CORPUS)).filter((name) => name.endsWith(".txt")).sort();
  return Promise.all(
    names.map(async (name) => read(await readFile(new URL(name, CORPUS), "latin1"))),
  );
}

/** 역할극은 면접관이 수준을 보고 골라서 답을 미리 알려 주는 셈이라, 그림 설명과 함께 빼요. */
function read(file: string): Interview {
  const inside = (tag: string) => [...file.matchAll(new RegExp(`<${tag}>(.*?)</${tag}>`, "gs"))];
  const chats = [...inside("stage1"), ...inside("followup"), ...inside("stage5")].map(
    ([, chat = ""]) => chat,
  );
  const sst = Number(inside("SST_level")[0]?.[1]);
  return {
    sst,
    verbatim: chats.flatMap((chat) => turnsIn(chat, spoken)),
    tidied: chats.flatMap((chat) => turnsIn(chat, tidy)),
  };
}

/** 면접관이 "uh-huh"만 했으면 말을 끊은 게 아니라서 앞말에 이어 붙여요. */
function turnsIn(chat: string, write: (marked: string) => string): string[] {
  const turns: string[] = [];
  let isOpen = false;
  for (const [, who, marked = ""] of chat.matchAll(/<([AB])>(.*?)<\/\1>/gs)) {
    if (who === "A") {
      if (!NODDING.test(spoken(marked).trim())) isOpen = false;
      continue;
    }
    const text = write(marked).replace(/\s+/g, " ").trim();
    if (!/[a-z]/i.test(text)) continue;
    if (isOpen) turns.push(`${turns.pop()} ${text}`);
    else turns.push(text);
    isOpen = true;
  }
  return turns;
}

/** 들리는 대로 다 적은 글이에요. */
function spoken(marked: string): string {
  return unmark(
    marked.replace(/<H\b[^>]*>[^<]*<\/H>/g, " Sam ").replace(/<(nvs|JP)>.*?<\/\1>/g, " "),
  );
}

/** 더듬거나 되풀이한 말을 받아쓰기가 알아서 지운 글이에요. */
function tidy(marked: string): string {
  let text = marked.replace(/<H\b[^>]*>[^<]*<\/H>/g, " Sam ");
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/<(F|R|SC|CO|nvs|JP)>[^<]*<\/\1>/g, " ");
    text = text.replace(/<(?!(?:F|R|SC|CO|nvs|JP)>)([A-Za-z]+)(?:\s[^>]*)?>([^<]*)<\/\1>/g, " $2 ");
  }
  return unmark(text);
}

function unmark(text: string): string {
  return text.replace(/<\.+><\/\.+>/g, " ").replace(/<[^>]*>/g, " ");
}
