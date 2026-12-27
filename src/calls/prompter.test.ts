import assert from "node:assert/strict";
import { test } from "node:test";
import type { Message } from "../conversation/parts.ts";
import { type Cues, prompted } from "./prompter.ts";

const them = (content: string): Message => ({ role: "user", content });
const me = (content: string): Message => ({ role: "assistant", content });

/** 정해 둔 답을 한 글자씩 내보내는 모델이에요. 마지막으로 받은 말과 실제로 나간 말을 돌려줘요. */
async function answer(messages: Message[], reply = "Okay.", cues: Partial<Cues> = {}) {
  let asked = "";
  const brain = {
    async *answer(given: Message[]) {
      asked = given.at(-1)?.content ?? "";
      yield* reply;
    },
  };
  const all: Cues = {
    friend: "Victor",
    others: [],
    phrases: [],
    enoughWords: 100,
    minutesLeft: () => 9,
    ...cues,
  };
  let said = "";
  const { signal } = new AbortController();
  for await (const piece of prompted(brain, all).answer(messages, signal)) said += piece;
  return { asked, said };
}

test("방금 물었으면 이번에는 묻지 말라고 알려 준다", async () => {
  const { asked } = await answer([me("How was it?"), them("Good.")]);
  assert.match(asked, /^\[You asked something last time.+\]\nGood\.$/);
  assert.equal((await answer([me("Sounds good."), them("Yeah.")])).asked, "Yeah.");
});

test("아직 안 쓴 표현만 권하고, 하나 쓰고 나면 한동안 권하지 않는다", async () => {
  const phrases = [
    { say: "to be fair", pattern: null },
    { say: "at the last minute", pattern: null },
  ];
  const offered = async (...lines: string[]) =>
    (await answer([...lines.flatMap((line) => [me(line), them("Yeah.")])], "", { phrases })).asked;
  assert.match(await offered("Hey."), /"to be fair", "at the last minute"/);
  assert.equal(await offered("To be fair, I was late."), "Yeah.");
  assert.match(
    await offered("To be fair, I was late.", "A", "B", "C"),
    /way: "at the last minute"\./,
  );
});

test("다른 사용자를 두고 물으면, 아는 것만 말하라고만 알려 준다", async () => {
  const others = [
    { name: "김서연", goesBy: "Seoyeon" },
    { name: "선", goesBy: "Sun" },
  ];
  const phrases = [{ say: "to be fair", pattern: null }];
  const asked = async (...said: string[]) => {
    const messages = said.map((text, i) => (i % 2 ? them(text) : me(text)));
    return (await answer(messages, "", { others, phrases })).asked;
  };
  const about = (name: string) =>
    new RegExp(`^\\[You don't tell on .+ About ${name}, [^\\]]+\\]\\n[^[]+$`);
  assert.match(await asked("Hey.", "What does Seoyeon say about me?"), about("Seoyeon"));
  assert.match(await asked("Hey.", "서연이는 나에 대해 뭐라고 해?"), about("Seoyeon"));
  assert.match(await asked("Hey.", "Tell me about Sun."), about("Sun"));
  // 이름을 다시 부르지 않고 이어서 묻기도 해요.
  const earlier = ["Hey.", "You know Seoyeon from college, right?", "Yeah."];
  assert.match(await asked(...earlier, "Did she have a boyfriend?"), about("Seoyeon"));
  assert.match(
    await asked("Hey.", "I met Sun.", "How's Seoyeon?", "Is she okay?"),
    about("Seoyeon"),
  );

  const unrelated = [
    ["Hey.", "Seoyeon got a new dog."],
    ["Hey.", "My boss is angry. Do you think he hates me?"],
    ["Hey.", "Is Sunday okay?"],
    [...earlier, "What did you study?"],
  ];
  for (const said of unrelated) assert.doesNotMatch(await asked(...said), /tell on/);
});

test("상대가 먼저 쓴 표현은 더 권하지 않는다", async () => {
  const phrases = [{ say: "it depends on …", pattern: null }];
  const { asked } = await answer([me("Nice."), them("It depends on the day.")], "", { phrases });
  assert.equal(asked, "It depends on the day.");
});

test("상대가 막혔다는 표시가 있으면 다른 귀띔을 보태지 않는다", async () => {
  const stuck = "I want to\n[They got stuck there and went quiet. Help them out.]";
  assert.equal((await answer([me("What do you want?"), them(stuck)])).asked, stuck);
});

test("못 알아들었다고 하면, 탓하지 말고 쉽게 다시 말하라고만 알려 준다", async () => {
  const asked = async (said: string) =>
    (await answer([me("Did you eat?"), them(said)], "Sorry.")).asked;
  for (const said of [
    "In the bakery? Uh... No, I don't understand what you're saying.",
    "Sorry, I didn't catch that.",
    "I can't hear you.",
    "Can you say that again?",
    "Hmm?",
    "Sorry, what?",
    "뭐라고? 못 알아들었어.",
    "뭐라고요?",
    "무슨 말인지 모르겠어.",
  ]) {
    assert.match(await asked(said), /^\[They didn't get you[^\n]+\n[^[]+$/, said);
  }
  for (const said of [
    "I don't understand him.",
    "I didn't get the job.",
    "What a day.",
    "What did you eat?",
    "그걸 뭐라고 하지",
    "오늘 뭐 했어?",
    "우리 동네 빵집 알아?",
    "Sorry.",
  ]) {
    assert.doesNotMatch(await asked(said), /They didn't get you/, said);
  }
});

test("시간이 다 되어 가면 그것만 알려 준다", async () => {
  const messages = [me("How was it?"), them("Good.")];
  const { asked } = await answer(messages, "Okay.", { minutesLeft: () => 1 });
  assert.match(asked, /^\[You need to get going soon[^\n]+\nGood\.$/);
  assert.match((await answer(messages, "", { minutesLeft: () => -1 })).asked, /\[hang up\]/);
});

test("충분히 말했으면 문장이 끝나는 곳에서, 다른 이야기로 넘어가면 문단 앞에서 멈춘다", async () => {
  const say = async (reply: string) => (await answer([them("Hi")], reply, { enoughWords: 6 })).said;
  // 뒤에 빈칸이 붙어야 목소리가 문장이 끝난 줄 알고 바로 읽어요.
  assert.equal(
    await say("I had soup. It was way too hot. Then I went home."),
    "I had soup. It was way too hot. ",
  );
  assert.equal(await say("That's a long day.\n\nMy cat ate a moth."), "That's a long day. ");
  assert.equal(await say("Ugh.\n\nThat's the worst."), "Ugh.\n\nThat's the worst.");
  assert.equal(await say("It cost 3.50 at the store"), "It cost 3.50 at the store");
});

test("말끝을 흐리거나 줄여 쓴 말에서는 멈추지 않는다", async () => {
  const say = async (reply: string) => (await answer([them("Hi")], reply, { enoughWords: 6 })).said;
  assert.equal(
    await say("Yeah so it was kind of... a whole thing. Anyway."),
    "Yeah so it was kind of... a whole thing. ",
  );
  assert.equal(await say("I was up at five a.m. again. Ugh."), "I was up at five a.m. again. ");
  assert.equal(
    await say("And then I ran into Mr. Lee. Of course."),
    "And then I ran into Mr. Lee. ",
  );
  for (const name of [
    "Mt. Halla",
    "St. James",
    "J. Crew",
    "U.S. customs",
    "7 A.M. yoga",
    "the F.B.I. museum",
    "the Korea vs. Japan game",
  ]) {
    const reply = `It took me an hour at ${name}. Ugh.`;
    assert.equal(await say(reply), `It took me an hour at ${name}. `);
  }
});

test("대문자 하나로 끝난 문장에서도 멈춘다", async () => {
  for (const start of [
    "You hate it, and so do I.",
    "I got it with plan B!",
    "Wait, is that vitamin C?",
  ]) {
    const { said } = await answer([them("Hi")], `${start} Anyway, bye.`, { enoughWords: 5 });
    assert.equal(said, `${start} `);
  }
});

test("전화가 알아듣는 표시는 남기고, 소리 내어 읽으면 안 되는 지문은 뺀다", async () => {
  const say = async (reply: string) => (await answer([them("Hi")], reply, { enoughWords: 4 })).said;
  assert.equal(await say("[listening]"), "[listening]");
  assert.equal(await say("Ha. [laughs] You did? [listening]"), "Ha.  You did? ");
  assert.equal(await say("Okay, go to sleep.\n\nBye!\n[hang up]"), "Okay, go to sleep. [hang up]");
  assert.equal(await say("Bye! [hang up]"), "Bye! [hang up]");
});

test("대본처럼 앞에 단 자기 이름은 뺀다", async () => {
  const say = async (reply: string) => (await answer([them("Hi")], reply)).said;
  assert.equal(await say("Victor: The van's dead."), "The van's dead.");
  assert.equal(await say("Victor's here."), "Victor's here.");
  assert.equal(await say("Vic"), "Vic");
  assert.equal(await say("Emma: that's who I mean."), "Emma: that's who I mean.");
});

test("상대가 한 한국어를 따라 말하면 그 말만 뺀다", async () => {
  const { said } = await answer([them("너무 아까워.")], "Yeah, 아까워요. All that butter, gone.");
  assert.equal(said, "Yeah, . All that butter, gone.");
});
