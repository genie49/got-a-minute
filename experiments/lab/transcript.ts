import type { Said } from "../../src/conversation/turn.ts";

/** "Maisie: Hey!"처럼 쓴 통화를 줄마다 누가 한 말인지 나눠요. */
export function linesIn(text: string, friend: string, person: string): Said[] {
  return text.split("\n").flatMap((line): Said[] => {
    const [, name, words] = line.match(/^\W*(\w+)\W*:\W*(.+)$/) ?? [];
    if (!words) return [];
    if (name === friend) return [{ who: "friend", text: words.trim() }];
    if (name === person) return [{ who: "user", text: words.trim() }];
    return [];
  });
}
