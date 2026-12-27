// 원래 아는 사이인데 전화는 처음일 때, 친구가 처음 만난 사람처럼 인사하는지 첫마디만 받아 봐요.
//
//   node --env-file=.env experiments/05-friend-talk/known-friend.ts [--all]
import { addCall } from "../../src/calls/calls.ts";
import { prepare } from "../../src/calls/prepare.ts";
import { prompted } from "../../src/calls/prompter.ts";
import { callRules, PICKED_UP } from "../../src/conversation/signs.ts";
import { pretendDatabase } from "../../src/database/pretend.ts";
import { addStarterFriends } from "../../src/friends/starters.ts";
import { changeFriend } from "../../src/group/friends.ts";
import { createGroup } from "../../src/group/groups.ts";
import { addPerson } from "../../src/group/people.ts";
import { syncCatalogue } from "../../src/learning/expressions.ts";
import { spentUsd } from "../lab/model.ts";
import { labBrain } from "./simulate.ts";

const TIMES = 15;
const NOW = new Date("2026-03-10T19:30:00+09:00");
const HOW_THEY_MET: Record<string, string> = {
  Emma: "Minjun is an old friend. You two met in a drawing class two years ago.",
  Victor: "Minjun is an old friend. You two went to college together.",
};
const STRANGERS = /gave me your number|nice to meet|(?:you're|is this) minjun/i;
/** 고치기 전에는 카드에 무엇이 적혀 있든, 전화한 적이 없으면 이렇게 알려 줬어요. */
const asStrangers = (otherFriend: string) =>
  `This is the first time you two are talking, so say who you are and get to know each other a little. ${otherFriend} gave you the number and left out the rest: "${otherFriend} gave me your number, but didn't tell me a thing about you."`;

const db = await pretendDatabase();
await syncCatalogue(db);
const { group } = await createGroup(db, "실험");
const person = await addPerson(db, group.id, {
  name: "Minjun",
  goesBy: "Minjun",
  phone: "010-0000-0010",
});
const before = await spentUsd();
const said: Record<string, string[]> = { "고치기 전": [], 지금: [] };
for (const friend of await addStarterFriends(db, group.id, "2026-03-01")) {
  await changeFriend(db, friend, { card: `${friend.card}\n\n${HOW_THEY_MET[friend.name]}` });
  const call = await addCall(db, {
    friendId: friend.id,
    personId: person.id,
    direction: "to person",
    status: "finished",
    reason: "You two haven't caught up in a while, and you want to hear what Minjun's up to.",
  });
  const { briefing, enoughWords, otherFriend } = await prepare(db, call, NOW);
  await db.query("delete from calls where id = $1", [call.id]);
  const old = briefing.replace(/^You two already know .+$/m, asStrangers(otherFriend?.name ?? ""));
  if (old === briefing) throw new Error("원래 아는 사이라고 알려 주는 줄이 없어요.");
  const firstLine = async (given: string, sample: number) => {
    const cues = {
      friend: friend.name,
      others: [],
      phrases: [],
      enoughWords,
      minutesLeft: () => 9,
    };
    const messages = [
      { role: "system" as const, content: `${given}\n\n${callRules(true)}` },
      { role: "user" as const, content: `${PICKED_UP}\n여보세요?` },
    ];
    let text = "";
    const brain = prompted(labBrain(sample, "05 아는 사이의 첫 통화"), cues);
    for await (const piece of brain.answer(messages, new AbortController().signal)) text += piece;
    return `${friend.name}: ${text.trim().replace(/\s+/g, " ")}`;
  };
  const samples = Array.from({ length: TIMES }, (_, sample) => sample);
  await Promise.all(
    Object.entries({ "고치기 전": old, 지금: briefing }).map(async ([arm, given]) => {
      said[arm]?.push(...(await Promise.all(samples.map((sample) => firstLine(given, sample)))));
    }),
  );
}
await db.close();
for (const [arm, lines] of Object.entries(said)) {
  const strange = lines.filter((line) => STRANGERS.test(line));
  console.log(
    `${arm}: 첫마디 ${lines.length}번 가운데 처음 만난 사람처럼 인사함 ${strange.length}`,
  );
  if (process.argv.includes("--all")) for (const line of lines) console.log(`  ${line}`);
}
console.log(`쓴 돈 ${((await spentUsd()) - before).toFixed(3)}달러`);
process.exit(0);
