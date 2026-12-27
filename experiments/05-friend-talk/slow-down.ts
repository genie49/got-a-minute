// 너무 빠르다고 했을 때, 못 알아들은 말을 쉽게 다시 해 주는지 봐요. 소리는 코드가 늦춰요.
//
//   node --env-file=.env experiments/05-friend-talk/slow-down.ts
import { mannerFor } from "../../src/calls/briefing.ts";
import { prompted } from "../../src/calls/prompter.ts";
import type { Message } from "../../src/conversation/parts.ts";
import { callRules } from "../../src/conversation/signs.ts";
import { spentUsd } from "../lab/model.ts";
import { labBrain } from "./simulate.ts";

const TIMES = 6;
const LEVEL = 1.5;
const LAST = "Captain's sitting on the clean laundry again. Any pile of warm clothes is his.";
const ASKS = ["You talk too fast. Slow down please.", "천천히 말해 줘. 못 알아듣겠어."];

const system = `You're Emma, on the phone with your friend Tei. Captain is your cat.\n\n${mannerFor(LEVEL, "Tei")}\n\n${callRules(true)}`;
const before = await spentUsd();
const answers = ASKS.flatMap((ask) =>
  ["귀띔 없음", "귀띔"].flatMap((way) =>
    Array.from({ length: TIMES }, async (_, sample) => {
      const messages: Message[] = [
        { role: "system", content: system },
        { role: "user", content: "Hello?" },
        { role: "assistant", content: LAST },
        { role: "user", content: ask },
      ];
      const brain = labBrain(sample, "05 천천히");
      const cues = {
        friend: "Emma",
        others: [],
        phrases: [],
        enoughWords: 9,
        minutesLeft: () => 9,
      };
      const asked = way === "귀띔" ? prompted(brain, cues) : brain;
      let text = "";
      for await (const piece of asked.answer(messages, new AbortController().signal)) text += piece;
      return `${way} | ${ask} | ${text.trim()}`;
    }),
  ),
);
console.log((await Promise.all(answers)).join("\n"));
console.log(`$${((await spentUsd()) - before).toFixed(4)}`);
