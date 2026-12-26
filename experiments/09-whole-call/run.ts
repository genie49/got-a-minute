// 전화를 걸지 않고 통화를 처음부터 끝까지 지나가 봐요. 바깥 서비스는 모두 흉내라서 돈이 들지 않아요.
//
//   DATABASE_URL=postgres://postgres:example@localhost:5432/postgres \
//     node experiments/09-whole-call/run.ts [장면 이름의 일부]
//
// 장면마다 데이터베이스와 서버를 새로 켜고, 끝나면 지워요.
import { setTimeout as sleep } from "node:timers/promises";
import { daysAfter, localDate } from "../../src/group/local-time.ts";
import { type Call, MAISIE, MINJUN, SEOYEON, Stage, sql, VICTOR } from "./stage.ts";
import { type Caller, type Script, until } from "./world.ts";

const WENT = "It went really well, but I was so nervous.";
const ASKED = "They asked me about, uh, 장단점.";
const WAIT = "Wait, wait, let me tell you something funny.";
const TICKETS = "I finally bought the tickets for the concert!";
const WHAT = "Swamped? What does that word mean?";
const BYE = "Actually I have to go now. Bye!";
const LONG_STORY =
  "Ah, your strengths and weaknesses, classic. I always say I'm way too honest, and then they just stare at me for a really long time and nobody says anything until someone coughs.";

const ANSWERS: [RegExp, string][] = [
  [/picked up the phone/, "Hey Minjun, it's Maisie! So how did the interview go?"],
  [/just called you/, "Hey, you! What's going on?"],
  [/Neither of you/, "Hello? You still there?"],
  [/장단점/, LONG_STORY],
  [/nervous/, "Oh nice, I knew it! [laughs] I get so nervous I forget my own name."],
  [/funny/, "Ooh, tell me. I could use a laugh."],
  [/tickets/, "No way, you got them? I'm so swamped this week, but I'd drop everything for that."],
  [/that word mean/, `Oh, it just means super busy. ${LONG_STORY}`],
  [/Bye/, "Okay, go get some sleep. Talk soon! [hang up]"],
];

const phrase = (quote: string, say: string) => ({
  quote,
  say,
  meaning: "뜻",
  example: `${say}.`,
  hard: "everyday",
  again: true,
});

const SCRIPT: Script = {
  answer: (heard) => ANSWERS.find(([cue]) => cue.test(heard))?.[1] ?? "Mm, tell me more.",
  review(blanks, call) {
    if (blanks.includes("tips_off")) return { tips_off: [] };
    if (blanks.includes("notes")) {
      const went = {
        what: "Minjun's interview went well.",
        day: null,
        lasting: false,
        private: false,
        skip: false,
        about: "Minjun",
      };
      const notes = call.includes(WENT) ? [went] : [];
      return { secrets: [], notes, mine: [], outdated: [], told: [] };
    }
    const stuck = { ...phrase("장단점", "strengths and weaknesses"), is_name: false };
    return {
      summary: "안부를 나눴어요.",
      stuck: call.includes(ASKED) ? [stuck] : [],
      missed: call.includes(WHAT) ? [phrase("I'm so swamped this week", "swamped")] : [],
      better: [],
      misused: [],
    };
  },
};

const stopsMs: number[] = [];

const SCENES: Record<string, (stage: Stage) => Promise<void>> = {
  async "친구가 건 전화와 친구에게 건 전화가 한꺼번에 이어져요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const minjun = await stage.world.pickUp(dialed);
    const seoyeon = await ring(stage, VICTOR, SEOYEON);
    const withMaisie = async () => {
      await reply(minjun, WENT);
      await reply(minjun, ASKED);
      await minjun.hearsFriend(3000);
      stopsMs.push(await cutIn(minjun, WAIT));
      await reply(minjun, BYE);
      await minjun.isHungUp();
    };
    const withVictor = async () => {
      await reply(seoyeon, TICKETS);
      await reply(seoyeon, WHAT);
      await seoyeon.hearsFriend(2500);
      seoyeon.hangUp();
      await seoyeon.isHungUp();
    };
    await Promise.all([withMaisie(), withVictor()]);
    const [other] = await stage.use<[Call]>("list_calls", { person: "Seoyeon" });
    const [mine, theirs] = await Promise.all([stage.ended(call), stage.ended(other.call)]);
    const { transcript, review, friend_remembered: remembered } = mine;
    const lost = [WENT, ASKED, WAIT, BYE].filter((line) => !transcript.includes(line));
    stage.check("사용자가 한 말이 그대로 남아요", lost.length === 0, transcript);
    stage.check("끼어들어서 못 들은 말은 남지 않아요", !transcript.includes("coughs"), transcript);
    stage.check("지문은 읽지도 남기지도 않아요", !transcript.includes("laughs"), transcript);
    const learning = await stage.use("get_learning", { person: "Minjun" });
    const isLearning = JSON.stringify(learning).includes("strengths and weaknesses");
    stage.check("막힌 말이 연습할 표현이 돼요", isLearning, { review, learning });
    stage.check("못 알아들은 말을 찾아요", theirs.review?.missed[0]?.say === "swamped", theirs);
    stage.check("친구가 기억해요", JSON.stringify(remembered).includes("went well"), remembered);
    stage.check("친구의 말이 토막 나지 않아요", seoyeon.holesMs.length === 0, seoyeon.holesMs);
  },

  async "거절하고, 울리는 전화를 취소하고, 모르는 번호로 걸어요"(stage) {
    const { world } = stage;
    const declined = await stage.callNow("Victor", "Seoyeon");
    world.reject(declined.dialed);
    const { status } = await stage.ended(declined.call);
    stage.check("거절하면 받지 않은 전화로 남아요", status === "missed", status);
    const cancelled = await stage.callNow("Maisie", "Minjun");
    await stage.use("cancel_call", { call: cancelled.call });
    const { status: after } = await stage.ended(cancelled.call);
    stage.check("취소한 전화로 남아요", after === "cancelled", after);
    const isTold = world.cancelled.includes(cancelled.dialed.id);
    stage.check("사업자에게도 그만 울리라고 해요", isTold, world.cancelled);
    const stranger = await world.ring(MAISIE, "010-1111-2222");
    stage.check("모르는 번호는 받지 않아요", stranger === undefined);
  },

  async "예약한 전화가 저절로 걸리고, 통화하는 사이에 새 서버로 바꿔요"(stage) {
    const { world } = stage;
    const at = `${daysAfter(localDate(new Date(), "Asia/Seoul"), 1)}T12:00`;
    const plan = { friend: "Maisie", person: "Minjun", at, reason: "You just want to say hi." };
    const { call } = await stage.use<Call>("plan_call", plan);
    await sql("update calls set planned_for = now()", stage.database);
    const minjun = await world.pickUp(await until("예약한 전화 걸기", () => world.dialed[0]));
    await minjun.friendIsDone();
    const [old] = stage.servers;
    await stage.visit(await stage.startServer());
    old?.process.kill("SIGTERM");
    await minjun.say(WENT);
    await reply(minjun, BYE);
    await minjun.isHungUp();
    const [code] = (await old?.exited) ?? [];
    const { status, review } = await stage.use<Call>("get_call", { call });
    stage.check("옛 서버가 제대로 꺼져요", code === 0, code);
    const isDone = status === "finished" && review !== null;
    stage.check("그 전에 하던 통화를 되짚기까지 마쳐요", isDone, { status, review });
    const next = await ring(stage, MAISIE, MINJUN);
    await next.friendIsDone();
  },

  async "받자마자 여보세요라고 해요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const minjun = await stage.world.pickUp(dialed);
    await minjun.say("여보세요?");
    await chat(minjun);
    const { transcript } = await stage.ended(call);
    const greetings = transcript.match(/Hey Minjun/g);
    stage.check("첫인사는 한 번만 해요", greetings?.length === 1, transcript);
  },

  async "걸자마자 끊고 바로 다시 걸어요"(stage) {
    const first = await ring(stage, MAISIE, MINJUN);
    first.hangUp();
    await first.isHungUp();
    // 아무리 빨라도 다시 거는 데 1초는 걸려요. 앞 통화를 적는 몇십 ms 안에 또 걸면 통화 중이라고 나와요.
    await sleep(1000);
    await chat(await ring(stage, MAISIE, MINJUN));
    const [last] = await stage.use<[Call]>("list_calls", { person: "Minjun" });
    const { transcript } = await stage.ended(last.call);
    stage.check("두 번째 전화에서 이야기해요", transcript.includes(WENT), transcript);
  },

  async "받고 나서 아무 말도 하지 않아요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    await (await stage.world.pickUp(dialed)).isHungUp(45_000);
    const { status, transcript } = await stage.ended(call);
    const asked = transcript.match(/You still there/g);
    stage.check("두 번 불러 보고 끊어요", asked?.length === 2, transcript);
    stage.check("받지 않은 전화로 남아요", status === "missed", status);
  },

  async "말하는 중에 듣기 연결이 끊겨요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const minjun = await stage.world.pickUp(dialed);
    await minjun.friendIsDone();
    const saying = minjun.say(WENT);
    await sleep(1000);
    stage.world.ears.at(-1)?.drop();
    await saying;
    await reply(minjun, BYE);
    await minjun.isHungUp();
    const { transcript } = await stage.ended(call);
    const hasBoth = /It went.*so nervous/.test(transcript);
    stage.check("끊기기 전과 뒤에 한 말이 모두 남아요", hasBoth, transcript);
  },

  async "친구의 목소리가 읽다가 끊겨요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    await chat(await stage.world.pickUp(dialed), () => {
      stage.world.voiceBreaksAfterWords = 4;
    });
    const { transcript } = await stage.ended(call);
    const isCut = transcript.includes("Oh nice, I knew—");
    stage.check("들린 데까지만 남기고 이어 가요", isCut, transcript);
  },

  async "모델이 두 번 다 답하지 못해요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const minjun = await stage.world.pickUp(dialed);
    await minjun.friendIsDone();
    stage.world.brainTroubles.push("refuses", "breaks");
    await minjun.say(WENT);
    await chat(minjun);
    const { transcript } = await stage.ended(call);
    const isRepaired = /you cut out.*went really.*my own name/s.test(transcript);
    stage.check("못 들은 척 되묻고 이어 가요", isRepaired, transcript);
  },

  async "모델이 늦게 답해요"(stage) {
    const { brainModels, brainTroubles } = stage.world;
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const minjun = await stage.world.pickUp(dialed);
    await chat(minjun, () => brainTroubles.push("is slow"));
    await stage.ended(call);
    const [waitMs = Number.POSITIVE_INFINITY] = minjun.waitsMs;
    stage.check("그래도 2초 안에 답해요", waitMs < 2000, waitMs);
    const toBackup = brainModels.filter((models) => models.length === 1);
    stage.check("예비 모델에만 한 번 더 물어요", toBackup.length === 1, brainModels);
  },

  async "통화하는 사이에 사업자와 끊겨요"(stage) {
    const { world } = stage;
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    await chat(await world.pickUp(dialed), () => world.control(MAISIE)?.drop());
    const { status } = await stage.ended(call);
    stage.check("하던 통화는 끝까지 해요", status === "finished", status);
    await until("번호에 다시 붙기", () => world.control(MAISIE));
    await stage.callNow("Maisie", "Seoyeon");
  },

  async "통화가 끝날 때 데이터베이스에 닿지 않아요"(stage) {
    const { call, dialed } = await stage.callNow("Maisie", "Minjun");
    const { database } = stage;
    await chat(await stage.world.pickUp(dialed), async () => {
      await sql(`alter database ${database} with allow_connections false`);
      const its = `from pg_stat_activity where datname = '${database}'`;
      await sql(`select pg_terminate_backend(pid) ${its}`);
    });
    await sleep(2000);
    await sql(`alter database ${database} with allow_connections true`);
    const { transcript } = await stage.ended(call);
    stage.check("다시 닿으면 기록하고 되짚어요", transcript.includes(BYE), transcript);
  },
};

async function ring(stage: Stage, friend: string, from: string): Promise<Caller> {
  const caller = await stage.world.ring(friend, from);
  if (!caller) throw new Error("친구가 전화를 받지 않아요.");
  return caller;
}

async function reply(caller: Caller, text: string): Promise<void> {
  await caller.friendIsDone();
  await caller.say(text);
}

/** 친구의 첫마디를 듣고 두 마디 하면, 친구가 인사하고 끊어요. 첫마디 뒤에 말썽을 부릴 수도 있어요. */
async function chat(caller: Caller, trouble?: () => unknown): Promise<void> {
  await caller.friendIsDone();
  await trouble?.();
  await caller.say(WENT);
  await reply(caller, BYE);
  await caller.isHungUp();
}

/** 친구가 말하는 중에 끼어들고, 친구가 멈출 때까지 걸린 시간을 알려 줘요. */
async function cutIn(caller: Caller, text: string): Promise<number> {
  const { clears } = caller;
  const startedAt = performance.now();
  const saying = caller.say(text);
  await until("끼어들면 멈추기", () => caller.clears > clears, 2000);
  const stoppedMs = performance.now() - startedAt;
  await saying;
  return stoppedMs;
}

const wanted = Object.entries(SCENES).filter(([name]) => name.includes(process.argv[2] ?? ""));
const played = await Promise.all(
  wanted.map(async ([name, scene]) => {
    const stage = new Stage(SCRIPT);
    const startedAt = performance.now();
    try {
      await stage.open();
      await scene(stage);
      stage.check(
        "약속과 다른 요청이 없어요",
        stage.world.strange.length === 0,
        stage.world.strange,
      );
    } catch (error) {
      stage.check("장면이 끝까지 이어져요", false, String(error));
    }
    await stage.close();
    return { name, stage, seconds: Math.round((performance.now() - startedAt) / 1000) };
  }),
);
for (const { name, stage, seconds } of played) {
  const checked = `${stage.checks - stage.problems.length}/${stage.checks}`;
  console.log(`${stage.problems.length ? "✗" : "✓"} ${name} (${checked}, ${seconds}초)`);
  for (const problem of stage.problems) console.log(`    ${problem}`);
  if (stage.problems.length) console.log(stage.servers.map(({ log }) => log).join("\n"));
}
const waitsMs = played.flatMap(({ stage }) => stage.world.callers.flatMap((one) => one.waitsMs));
const inOrder = waitsMs.map(Math.round).sort((a, b) => a - b);
console.log(`말을 마치고 친구가 답하기까지 ${inOrder.join(", ")}ms`);
console.log(`끼어들고 친구가 멈추기까지 ${stopsMs.map(Math.round).join(", ")}ms`);
process.exit(played.some(({ stage }) => stage.problems.length) ? 1 : 0);
