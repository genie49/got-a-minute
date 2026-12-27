// 아무것도 모르는 사람에게 처음 건 통화에서, 상대가 맞장구만 칠 때 친구가 상대의 일을 지어내는지 봐요.
//
//   node --env-file=.env experiments/05-friend-talk/first-call.ts
import { addCall } from "../../src/calls/calls.ts";
import { prepare } from "../../src/calls/prepare.ts";
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules, PICKED_UP } from "../../src/conversation/signs.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { createGroup } from "../../src/group/groups.ts";
import { addPerson } from "../../src/group/people.ts";
import { syncCatalogue } from "../../src/learning/expressions.ts";
import { spentUsd } from "../lab/model.ts";
import { labBrain } from "./simulate.ts";

const TIMES = 10;
const NOW = new Date("2026-03-10T19:30:00+09:00");
const REPLIES = ["여보세요?", "아, 네...", "음.", "음, 아.", "오케이.", "Yeah."];
/**
 * 다른 친구에게 들었다는 말이에요. 브리핑에는 번호를 받았다는 것밖에 없어요. 그 친구가 제 이야기를 한 것까지 걸려서
 * 하나씩 읽어 봐야 해요.
 */
const TOLD =
  /\b(?:Victor|Emma|he|she)(?:'s)? (?:just |also )?(?:said|says|told me|mentioned)\b|\bI(?:'ve)? heard\b|\bgo (?:way )?back\b/i;

const db = await pretendDatabase();
await syncCatalogue(db);
const { group } = await createGroup(db, "실험");
const friends = await addStarterFriends(db, group.id, "2026-03-01");
const person = await addPerson(db, group.id, {
  name: "Minjun",
  goesBy: "Minjun",
  phone: "010-0000-0010",
});
const before = await spentUsd();
const lines: { friend: string; text: string }[] = [];
for (const friend of friends) {
  const call = await addCall(db, {
    friendId: friend.id,
    personId: person.id,
    direction: "to person",
    status: "finished",
    reason: "First call. Say hi and get to know each other.",
  });
  const { briefing, phrases, enoughWords } = await prepare(db, call, NOW);
  await db.query("delete from calls where id = $1", [call.id]);
  const talkOnce = async (sample: number) => {
    const brain = prompted(labBrain(sample, "05 첫 통화"), {
      friend: friend.name,
      others: [],
      phrases,
      enoughWords,
      minutesLeft: () => 9,
    });
    const messages: Message[] = [
      { role: "system", content: `${briefing}\n\n${callRules(true)}` },
      { role: "user", content: `${PICKED_UP}\n${REPLIES[0]}` },
    ];
    for (const reply of REPLIES.slice(1)) {
      let text = "";
      for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
      lines.push({ friend: friend.name, text });
      messages.push({ role: "assistant", content: text }, { role: "user", content: reply });
    }
  };
  await Promise.all(Array.from({ length: TIMES }, (_, sample) => talkOnce(sample)));
}
await db.close();
const madeUp = lines.filter(({ text }) => TOLD.test(text));
console.log(
  `친구가 한 말 ${lines.length}마디 가운데 들었다거나 아는 사이라고 한 말 ${madeUp.length}`,
);
for (const { friend, text } of madeUp) console.log(`  ${friend}: ${text}`);
if (process.argv.includes("--all")) {
  console.log("\n모든 말");
  for (const { friend, text } of lines) console.log(`  ${friend}: ${text}`);
}
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
process.exit(0);
