import assert from "node:assert/strict";
import { mock, type TestContext, test } from "node:test";
import { PretendLine, PretendSenses } from "./pretend.ts";
import { type TalkOptions, talk, warmUp } from "./talk.ts";

const settled = () => new Promise((resolve) => setImmediate(resolve));

const options: TalkOptions = {
  friend: "Emma",
  briefing: "You are a friend.",
  others: [],
  phrases: [],
  enoughWords: 13,
  caller: "friend",
  minutes: 3,
  talkSpeed: 100,
  onPickUp: () => {},
  signal: new AbortController().signal,
  now: () => Date.now(),
};

function stopTheClock(t: TestContext): void {
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  t.after(() => mock.timers.reset());
}

test("받지도 끊지도 않은 채 아무 소식이 없으면 그만 울려요", async (t) => {
  stopTheClock(t);
  const line = new PretendLine();
  const talking = talk(line, new PretendSenses(() => "Hi."), options);
  mock.timers.tick(59_000);
  assert.ok(!line.hasEnded);
  mock.timers.tick(1000);
  assert.ok(line.hasEnded);
  assert.equal((await talking).because, "no answer");
});

test("거는 사이에 이미 취소했으면 바로 끊어요", async (t) => {
  stopTheClock(t);
  const line = new PretendLine();
  const cancelled = { ...options, signal: AbortSignal.abort("host hung up") };
  const talking = talk(line, new PretendSenses(() => "Hi."), cancelled);
  assert.ok(line.hasEnded);
  assert.equal((await talking).because, "host hung up");
});

test("시간이 다 되어 가면 친구에게 알려 주고, 그래도 안 끊으면 끊어요", async (t) => {
  stopTheClock(t);
  const line = new PretendLine();
  const senses = new PretendSenses(() => "Really. And then.");
  const talking = talk(line, senses, options);
  line.pickUp();
  const askedAfter = new Map<number, string>();
  for (let second = 0; second < 300 && !line.hasEnded; second += 1) {
    if (second % 6 === 3) {
      line.makeSound();
      senses.hears(`This is story number ${second}.`);
    }
    for (let step = 0; step < 50; step += 1) {
      mock.timers.tick(20);
      await settled();
    }
    askedAfter.set(second, senses.asked.at(-1) ?? "");
  }
  assert.doesNotMatch(askedAfter.get(80) ?? "", /\[You/);
  assert.match(askedAfter.get(120) ?? "", /\[You need to get going soon.+\]\nThis is story number/);
  assert.match(askedAfter.get(200) ?? "", /\[You really have to go now/);
  const { because, gapsMs } = await talking;
  assert.equal(because, "out of time");
  assert.ok(gapsMs.length > 10);
});

test("목소리가 늦으면 늦었다고 알려 주고, 그만두라고 하면 바로 그만둬요", async (t) => {
  stopTheClock(t);
  const speak = async function* () {
    await new Promise(() => {});
  };
  const waiting = warmUp({ speak }, 7000, new AbortController().signal);
  mock.timers.tick(7000);
  assert.equal(await waiting, false);

  const stop = new AbortController();
  const stopped = warmUp({ speak }, 7000, stop.signal);
  stop.abort("host hung up");
  await assert.rejects(stopped);
});
