import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { ECHO, FAINT, type Friend, NOISY, PretendCall, SOFT, WORD_MS } from "./pretend.ts";

/** 첫마디를 나누고 사용자가 말할 차례까지 온 통화예요. */
async function chatting(t: TestContext, friend: Friend, voice?: number): Promise<PretendCall> {
  const call = new PretendCall(t, friend);
  if (voice) call.voice = voice;
  await call.pickUp();
  await call.pass(200);
  await call.says("Hello?");
  await call.pass(3000);
  call.moments.length = 0;
  call.asked.length = 0;
  return call;
}

/** 이만큼 조용히 기다리면서, 친구가 얼마 만에 말하기 시작하는지 재요. */
async function gapWithin(call: PretendCall, ms: number): Promise<number> {
  const from = Date.now();
  await call.pass(ms);
  return (call.friendSpoke.find((sound) => sound.from >= from)?.from ?? Infinity) - from;
}

/** 마지막으로 답을 만들 때 모델이 받은 글이에요. */
const lastAsked = (call: PretendCall) => call.asked.at(-1)?.slice(1) ?? [];
const lastHeard = (call: PretendCall) => lastAsked(call).at(-1)?.content ?? "";
const stoppedBy = (call: PretendCall) => call.friendSpoke.at(-1)?.to ?? 0;
const finished = (call: PretendCall) =>
  call.moments.flatMap((moment) => (moment.type === "finished" ? [moment.text] : []));

const okay: Friend = () => "Okay.";
const STORY = "So I was at the bus stop and this guy walks up to me with a huge dog.";
const tellsStory: Friend = () => STORY;

// ---- 전화를 받을 때 ----

test("첫마디를 미리 준비해서, 전화를 받고 인사하면 바로 말해요", async (t) => {
  const call = new PretendCall(t, okay);
  await call.pickUp();
  await call.pass(200);
  await call.says("Hello?");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 600, `${gap}ms`);
  assert.deepEqual(finished(call), ["Hey! Got a minute?"]);
  assert.equal(call.asked.length, 1);
});

test("전화를 받고 말이 없으면 친구가 먼저 말해요", async (t) => {
  const call = new PretendCall(t, okay);
  await call.pickUp();
  const gap = await gapWithin(call, 3000);
  assert.ok(gap >= 1000 && gap <= 1500, `${gap}ms`);
  assert.equal(call.settles, 0);
});

test("전화를 받자마자 한 말이 인사가 아니면 거기에 답해요", async (t) => {
  const call = new PretendCall(t, () => "Oh, call me later then!");
  await call.pickUp();
  await call.says("Sorry I'm in a meeting");
  await call.pass(3000);
  const content = "[They just picked up the phone.]\nSorry I'm in a meeting";
  assert.deepEqual(lastAsked(call), [{ role: "user", content }]);
  assert.deepEqual(finished(call), ["Oh, call me later then!"]);
});

test("받으면서 한 인사는 다른 말로 적힐 때가 많아서 모델에 전하지 않아요", async (t) => {
  const call = new PretendCall(t, okay);
  await call.pickUp();
  await call.says("배달이요");
  await call.pass(3000);
  await call.says("I just got home");
  await call.pass(3000);
  assert.deepEqual(lastAsked(call), [
    { role: "user", content: "[They just picked up the phone.]" },
    { role: "assistant", content: "Hey! Got a minute?" },
    { role: "user", content: "I just got home" },
  ]);
});

test("사용자가 건 전화는 받으면서 친구가 먼저 말해요", async (t) => {
  const call = new PretendCall(t, () => "Hey, what's up?", "user");
  await call.pickUp();
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 600, `${gap}ms`);
  const content = "[They just called you, and you picked up.]";
  assert.deepEqual(lastAsked(call), [{ role: "user", content }]);
});

test("사용자가 전화를 걸어 바로 인사해도 준비해 둔 첫마디로 답해요", async (t) => {
  const call = new PretendCall(t, () => "Hey, what's up?", "user");
  await call.pickUp();
  await call.says("Hey Maisie!");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 600, `${gap}ms`);
  assert.equal(call.asked.length, 1);
});

// ---- 언제 답할지 ----

test("말을 마치면 1초 안에 답해요", async (t) => {
  const call = await chatting(t, okay);
  await call.says("I went to the store");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 1000, `${gap}ms`);
  assert.equal(call.asked.length, 1);
});

test("잠깐 쉬었다가 한 문장을 더 해도 늦지 않게 답해요", async (t) => {
  const call = await chatting(t, okay);
  await call.says("I'm home now");
  await call.pass(600);
  await call.says("I went to the store");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 1000, `${gap}ms`);
});

test("확정되면서 낱말 끝의 s만 바뀌면, 미리 준비한 답을 그대로 말해요", async (t) => {
  const call = await chatting(t, okay);
  call.missesPlurals = true;
  await call.says("I bought three apples");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 1000, `${gap}ms`);
  assert.equal(call.asked.length, 1);
});

test("소리로는 모를 만큼 작게 들리는 전화에서도 글을 보고 답해요", async (t) => {
  const call = await chatting(t, okay, SOFT);
  await call.says("I went to the store");
  await call.pass(3000);
  assert.equal(lastHeard(call), "I went to the store");
  assert.equal(call.count("started"), 1);
});

test("말하다가 잠깐 쉴 때는 확정하지 않아서, 문장이 토막 나지 않아요", async (t) => {
  const call = await chatting(t, okay);
  const before = call.settles;
  await call.says("So I will bring", false);
  await call.pass(500);
  await call.says("some coffee");
  await call.pass(3000);
  assert.equal(call.settles, before + 1);
  assert.equal(lastHeard(call), "So I will bring some coffee");
});

const waitsForNoun: Friend = (heard) => {
  if (heard.includes("[They got stuck")) return "The convenience store?";
  return heard.endsWith("the") ? "[listening]" : "Oh nice!";
};

test("말을 못 끝낸 것 같으면 기다렸다가, 이어서 한 말까지 듣고 답해요", async (t) => {
  const call = await chatting(t, waitsForNoun);
  await call.says("So yesterday I went to the");
  await call.pass(2200);
  assert.equal(call.count("started"), 0);
  await call.says("convenience store");
  await call.pass(3000);
  assert.equal(lastHeard(call), "So yesterday I went to the convenience store");
  assert.deepEqual(finished(call), ["Oh nice!"]);
});

test("낱말을 못 찾고 오래 막혀 있으면 거들어요", async (t) => {
  const call = await chatting(t, waitsForNoun);
  await call.says("So yesterday I went to the");
  await call.pass(5000);
  assert.match(lastHeard(call), /^So yesterday I went to the\n\[They got stuck/);
  assert.deepEqual(finished(call), ["The convenience store?"]);
  // 기다리는 방법까지 알려 주면 거들 차례에도 가끔 더 기다려요.
  const canWait = call.asked.map(([rules]) => rules?.content.includes("[listening]"));
  assert.deepEqual(canWait, [true, false]);
});

test("거들려는 참에 말을 이으면 거들지 않아요", async (t) => {
  const call = await chatting(t, waitsForNoun);
  await call.says("So yesterday I went to the");
  await call.pass(2700);
  await call.says("convenience store");
  await call.pass(3000);
  assert.equal(lastHeard(call), "So yesterday I went to the convenience store");
  assert.deepEqual(finished(call), ["Oh nice!"]);
});

test("미리 만든 답은 말이 이어지면 버리고, 들려주지 않아요", async (t) => {
  const call = await chatting(t, (heard) =>
    heard.endsWith("yesterday") ? "Oh, just yesterday?" : "Wow, with who?",
  );
  await call.says("I met him yesterday");
  await call.pass(800);
  await call.says("at the park");
  await call.pass(3000);
  assert.deepEqual(finished(call), ["Wow, with who?"]);
});

test("말이 끝난 줄 알고 들어갔으면 물러나, 앞뒤 말을 하나로 듣고 답해요", async (t) => {
  const call = await chatting(t, (heard) =>
    heard.endsWith("store") ? "Nice! What did you buy there?" : "Triangle rice balls are the best!",
  );
  await call.says("I went to the store");
  await call.pass(1200);
  await call.says("and bought some rice balls");
  assert.equal(call.isFriendSpeaking, false);
  await call.pass(5000);
  assert.equal(lastHeard(call), "I went to the store and bought some rice balls");
  assert.deepEqual(finished(call), ["Triangle rice balls are the best!"]);
});

test("잘못 들어가는 일이 거듭되면 조금 더 기다렸다가 말해요", async (t) => {
  const call = await chatting(t, () => "Nice! What did you buy there?");
  await call.says("I am home now");
  const before = await gapWithin(call, 5000);
  for (const rest of ["and bought some rice balls", "and ate them all"]) {
    await call.says("I went to the store");
    await call.pass(1300);
    await call.says(rest);
    await call.pass(5000);
  }
  assert.equal(call.count("gave way"), 2);
  await call.says("but they were cold");
  const after = await gapWithin(call, 5000);
  assert.ok(after >= before + 300, `${before}ms, ${after}ms`);
  await call.says("and then", false);
  const unfinished = await gapWithin(call, 5000);
  assert.ok(unfinished <= 1800, `${unfinished}ms`);
});

test("말끝을 맺지 않았으면 더 기다렸다가 말해요", async (t) => {
  const call = await chatting(t, okay);
  await call.says("I think", false);
  const gap = await gapWithin(call, 4000);
  assert.ok(gap >= 1450 && gap <= 1800, `${gap}ms`);
});

test("억양이 강해서 글이 올 때마다 달라져도, 확정된 글로 늦지 않게 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.hasAccent = true;
  await call.says("I went to the store and bought rice balls");
  const gap = await gapWithin(call, 4000);
  assert.ok(gap <= 1400, `${gap}ms`);
  assert.equal(lastHeard(call), "I went to the store and bought rice balls");
  assert.equal(call.count("started"), 1);
});

test("주변이 시끄러워도 답할 때를 놓치지 않아요", async (t) => {
  const call = await chatting(t, okay);
  await call.says("I went to the store");
  // 카페처럼 소음이 끊겼다 이어졌다 해요.
  for (let i = 0; i < 6; i += 1) {
    await call.noise(300);
    await call.pass(300);
  }
  assert.equal(call.count("started"), 1);
});

test("말을 마치자마자 큰 소음이 이어져도 답해요", async (t) => {
  const call = await chatting(t, okay);
  await call.says("I went to the store");
  await call.pass(200);
  await call.noise(2400);
  assert.equal(call.count("started"), 1);
});

test("글이 늦게 올 때 잠깐 쉬었다가 말을 이어도, 그 위로 말하지 않아요", async (t) => {
  const call = await chatting(t, okay);
  call.lagMs = 800;
  await call.says("I went to the store");
  await call.pass(760);
  await call.says("and bought rice balls");
  await call.pass(3000);
  assert.equal(lastHeard(call), "I went to the store and bought rice balls");
  assert.equal(call.count("started"), 1);
});

test("늘 시끄러운 곳에서도 늦지 않게 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.background = FAINT;
  await call.pass(4000);
  await call.says("I went to the store");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 1200, `${gap}ms`);
});

test("글이 늦게 와도, 확정해 달라고 해서 늦지 않게 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.lagMs = 900;
  await call.says("cookies");
  const gap = await gapWithin(call, 3000);
  assert.ok(gap <= 1500, `${gap}ms`);
});

test("짧은 대답이 확정되면서 빈 글이 돼도, 그 전에 들은 말에 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.settlesEmpty = true;
  for (const [word, hasLeftovers] of [["yes", false] as const, ["sure", true] as const]) {
    call.hasLeftovers = hasLeftovers;
    await call.says(word);
    const gap = await gapWithin(call, 3000);
    assert.ok(gap <= 1200, `${gap}ms`);
    assert.equal(lastHeard(call), word);
  }
});

test("받아쓰기 연결이 잠깐 끊겨도, 다시 이어진 뒤에 온 말에 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.isCutOff = true;
  await call.says("yes");
  await call.pass(600);
  call.isCutOff = false;
  await call.pass(3000);
  assert.equal(lastHeard(call), "yes");
  assert.equal(call.count("started"), 1);
});

test("받아쓰기가 한참 밀려도, 늦게 온 말에 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.lagMs = 5000;
  call.settleMs = 1500;
  await call.says("yes");
  await call.pass(3000);
  assert.equal(lastHeard(call), "yes");
  assert.equal(call.count("started"), 1);
});

test("확정된 글이 조금 늦으면, 말하기 전에 기다렸다가 끝까지 들어요", async (t) => {
  const call = await chatting(t, (heard) => (heard.endsWith("and") ? "[listening]" : "Okay."));
  await call.says("I went to the store");
  await call.pass(400);
  // 마지막 낱말만 글이 밀려서, 확정된 글에야 들어 있어요.
  call.lagMs = 5000;
  call.settleMs = 900;
  await call.says("and", false);
  await call.pass(2400);
  assert.equal(call.count("started"), 0);
});

test("확정된 글이 늦게 와도, 그 전에 온 글로 답하고 두 번 듣지 않아요", async (t) => {
  const call = await chatting(t, okay);
  for (const settleMs of [1300, 2000]) {
    call.settleMs = settleMs;
    call.moments.length = 0;
    await call.says("I went to the", false);
    const gap = await gapWithin(call, 5000);
    assert.ok(gap <= 2300, `${gap}ms`);
    assert.equal(lastHeard(call), "I went to the");
    assert.equal(call.count("started"), 1);
  }
});

test("확정된 글이 늦게 오는 동안 글이 계속 바뀌어도, 오자마자 답을 준비해요", async (t) => {
  const call = await chatting(t, okay);
  call.hasAccent = true;
  call.settleMs = 1300;
  for (const line of ["I went to the store", "and bought rice balls"]) {
    await call.says(line);
    const gap = await gapWithin(call, 4000);
    assert.ok(gap <= 2500, `${gap}ms`);
    assert.equal(lastHeard(call), line);
  }
});

test("확정해 달라는 말이 사라져도, 다음 말을 듣고 답해요", async (t) => {
  const call = await chatting(t, okay);
  call.missesSettles = true;
  await call.says("I went to the store");
  await call.pass(3500);
  assert.equal(call.count("finished"), 1);
  call.missesSettles = false;
  await call.says("and bought rice balls");
  await call.pass(3000);
  assert.match(lastHeard(call), /and bought rice balls$/);
  assert.equal(call.count("finished"), 2);
  assert.equal(call.settles, 3);
});

test("말을 마치고 기침을 해도 늦지 않게 답해요", async (t) => {
  const call = await chatting(t, okay);
  const says = async (line: string) => {
    await call.says(line);
    await call.pass(500);
    await call.noise(100);
    const gap = await gapWithin(call, 5000);
    assert.ok(gap <= 1200, `${gap}ms`);
    assert.equal(lastHeard(call), line);
  };
  await says("I went to the store");
  call.hasLeftovers = true;
  await says("I bought rice balls");
  call.settlesEmpty = true;
  await says("they were still warm");
});

test("글에서만 쓰는 강조 표시는 읽지 않아요", async (t) => {
  const call = await chatting(t, () => "I love *Finding Nemo*!");
  await call.says("I watched a movie");
  await call.pass(4000);
  assert.deepEqual(finished(call), ["I love Finding Nemo!"]);
});

// ---- 말이 겹칠 때 ----

test("끼어들면 멈추고, 들린 데까지만 말한 것으로 기억해요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(3500);
  assert.equal(call.isFriendSpeaking, true);
  const cutIn = Date.now();
  await call.says("wait which bus stop?");
  assert.ok(stoppedBy(call) - cutIn <= 700, `${stoppedBy(call) - cutIn}ms`);
  await call.pass(1000);
  const [friend, user] = lastAsked(call).slice(-2);
  assert.match(friend?.content ?? "", /^So I was at the bus stop and .*—$/);
  assert.doesNotMatch(friend?.content ?? "", /huge dog/);
  assert.equal(user?.content, "wait which bus stop?");
});

test("글이 늦게 오고 낱말 사이가 비어도, 끼어들면 바로 멈춰요", async (t) => {
  const call = await chatting(t, tellsStory);
  call.lagMs = 900;
  await call.says("What happened today?");
  await call.pass(3500);
  const cutIn = Date.now();
  await call.says("wait");
  await call.pass(240);
  await call.says("wait");
  assert.equal(call.isFriendSpeaking, false);
  assert.ok(stoppedBy(call) - cutIn <= 700, `${stoppedBy(call) - cutIn}ms`);
});

test("짧은 맞장구에는 멈칫하지 않고 하던 말을 이어 가요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2000);
  await call.says("uh-h");
  await call.pass(1000);
  await call.says("yeah right");
  await call.pass(6000);
  const spoke = call.friendSpoke.at(-1);
  assert.equal((spoke?.to ?? 0) - (spoke?.from ?? 0), STORY.split(" ").length * WORD_MS);
  assert.deepEqual(finished(call), [STORY]);
  // 인사와 질문만 확정했어요. 맞장구는 답할 말이 아니라서 그대로 둬요.
  assert.equal(call.settles, 2);
});

test("맞장구가 길어서 멈췄으면, 끊긴 낱말부터 이어서 말해요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2000);
  await call.says("oh really wow haha");
  await call.pass(8000);
  assert.equal(call.count("held"), 1);
  assert.equal(call.count("went on"), 1);
  const spoken = call.friendSpoke.slice(-2).reduce((sum, { from, to }) => sum + to - from, 0);
  const repeated = spoken - STORY.split(" ").length * WORD_MS;
  assert.ok(repeated >= 0 && repeated <= WORD_MS, `${repeated}ms`);
  assert.deepEqual(finished(call), [STORY]);
});

test("소음에 멈추는 일이 거듭되면, 그 통화에서는 글이 올 때만 멈춰요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2000);
  for (let i = 0; i < 4; i += 1) {
    await call.noise(800);
    await call.pass(1200);
  }
  assert.equal(call.count("held"), 2);
  assert.equal(call.count("gave way"), 0);
});

test("소음이 끝없이 이어지면, 멈췄다가도 하던 말을 이어 가요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2000);
  await call.noise(2400);
  assert.equal(call.count("held"), 1);
  assert.equal(call.isFriendSpeaking, true);
});

test("친구가 묻자마자 겹쳐서 한 대답은 놓치지 않아요", async (t) => {
  const call = await chatting(t, () => "Wait, did you eat yet?");
  await call.says("I'm home now");
  await call.pass(1500);
  await call.says("yeah");
  assert.equal(call.isFriendSpeaking, true);
  await call.pass(3500);
  assert.equal(lastHeard(call), "yeah");
  await call.says("it was great");
  await call.pass(1500);
  assert.equal(lastHeard(call), "it was great");
});

test("끼어들다가 숨을 골라도 그 틈에 다시 말하지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2500);
  await call.says("oh really wow");
  await call.pass(400);
  await call.says("I have a question");
  await call.pass(1500);
  assert.equal(call.count("held"), 1);
  assert.equal(call.count("went on"), 0);
  assert.equal(lastHeard(call), "oh really wow I have a question");
});

test("맞장구로 시작해서 길게 끼어들어도, 말하는 동안 다시 말하지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  await call.says("What happened today?");
  await call.pass(2000);
  await call.says("oh wow okay yeah right I have a question");
  assert.equal(call.count("went on"), 0);
  assert.equal(call.count("gave way"), 1);
});

// ---- 멀리서 말소리가 날 때 ----

/** 몇 마디를 주고받아서, 사용자의 목소리가 평소에 얼마나 큰지 알게 된 통화예요. */
async function knowingVoice(t: TestContext): Promise<PretendCall> {
  const call = await chatting(t, (heard) => (heard.includes("happened") ? STORY : "Okay."));
  await call.says("I'm home now");
  await call.pass(2000);
  call.moments.length = 0;
  return call;
}

test("옆 사람의 말이 적혔다가 확정하면서 사라지면, 답하지 않고 기다려요", async (t) => {
  const call = await knowingVoice(t);
  call.voice = FAINT;
  call.settlesEmpty = true;
  await call.says("Dinner is almost ready, guys!");
  await call.pass(4000);
  assert.deepEqual(call.moments, []);
});

test("친구가 말할 때 옆 사람이 말해도 멈칫하지 않아요", async (t) => {
  const call = await knowingVoice(t);
  await call.says("What happened today?");
  await call.pass(2000);
  call.voice = FAINT;
  await call.says("Dinner is almost ready, guys!");
  await call.pass(6000);
  assert.deepEqual(finished(call), [STORY]);
  assert.equal(call.count("held"), 0);
});

test("스피커폰에서 작게 되돌아온 친구의 말은 사용자의 말에 섞이지 않아요", async (t) => {
  const call = await knowingVoice(t);
  const { voice } = call;
  await call.says("What happened today?");
  await call.pass(1500);
  call.voice = ECHO;
  await call.says("So I was at the bus stop");
  await call.pass(4000);
  call.voice = voice;
  await call.says("Which bus stop was it?");
  await call.pass(3000);
  assert.deepEqual(finished(call).slice(0, 1), [STORY]);
  assert.equal(lastHeard(call), "Which bus stop was it?");
});

test("스피커폰으로 바꿔 갑자기 작아진 목소리도, 한 번 알아들으면 바로 멈춰요", async (t) => {
  const call = await knowingVoice(t);
  call.voice = FAINT;
  await call.says("So tell me what happened today?");
  await call.pass(3500);
  assert.equal(lastHeard(call), "So tell me what happened today?");
  assert.equal(call.isFriendSpeaking, true);
  await call.says("wait which bus stop?");
  assert.equal(call.isFriendSpeaking, false);
});

// ---- 확정한 말이 한 번 더 적힐 때 ----

test("첫인사가 바로 한 번 더 적혀도 첫마디를 끝까지 해요", async (t) => {
  const call = new PretendCall(t, okay);
  call.hasLeftovers = true;
  await call.pickUp();
  await call.says("Hello?");
  await call.pass(3000);
  assert.deepEqual(finished(call), ["Hey! Got a minute?"]);
});

test("방금 한 말이 다르게 한 번 더 적혀도 멈추지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  call.hasLeftovers = true;
  call.hasAccent = true;
  await call.says("What happened today?");
  await call.pass(8000);
  call.settleMs = 1300;
  await call.says("What happened then?");
  await call.pass(8000);
  assert.deepEqual(finished(call), [STORY, STORY]);
  assert.equal(call.count("gave way"), 0);
});

test("친구가 말할 때 기침했는데 방금 한 말이 한 번 더 적혀도 멈추지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  call.hasLeftovers = true;
  await call.says("What happened today?");
  await call.pass(1300);
  assert.equal(call.isFriendSpeaking, true);
  await call.noise(100);
  await call.pass(8000);
  assert.deepEqual(finished(call), [STORY]);
  assert.equal(call.count("gave way"), 0);
});

test("시끄러운 곳에서 방금 한 말이 다르게 한 번 더 적혀도 멈추지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  call.hasLeftovers = true;
  call.hasAccent = true;
  call.background = NOISY;
  await call.pass(4000);
  await call.says("What happened today?");
  await call.pass(8000);
  assert.deepEqual(finished(call), [STORY]);
  assert.equal(call.count("gave way"), 0);
});

test("조용한데 한참 뒤에 엉뚱한 말이 적혀도 멈추지 않아요", async (t) => {
  const call = await chatting(t, tellsStory);
  call.hasLeftovers = true;
  call.hasAccent = true;
  call.leftoverAfterMs = 4000;
  await call.says("What happened today?");
  await call.pass(8000);
  assert.deepEqual(finished(call), [STORY]);
  assert.equal(call.count("gave way"), 0);
});

test("방금 한 말을 정말로 또 하면 알아들어요", async (t) => {
  const call = await chatting(t, () => "You sure?");
  await call.says("yeah");
  await call.pass(1600);
  await call.says("yeah");
  await call.pass(4000);
  assert.equal(lastHeard(call), "yeah");
  assert.equal(call.count("finished"), 2);
});

// ---- 조용할 때와 끊을 때 ----

test("둘 다 조용하면 다시 말을 걸고, 그래도 답이 없으면 끊어요", async (t) => {
  const call = await chatting(t, () => "You there?");
  // 톡 치는 소리는 너무 짧아서 말로 치지 않아요.
  await call.noise(100);
  await call.pass(8000);
  assert.match(lastHeard(call), /^\[Neither of you/);
  await call.pass(20_000);
  assert.equal(call.count("finished"), 2);
  assert.equal(call.hasEnded, true);
  const last = call.moments.at(-1);
  assert.equal(last?.type === "ended" && last.because, "nobody answers");
});

test("말소리는 들렸는데 글이 오지 않으면, 더 일찍 되물어요", async (t) => {
  const call = await chatting(t, () => "Sorry, what was that?");
  await call.noise(300);
  const gap = await gapWithin(call, 5000);
  assert.ok(gap >= 2500 && gap <= 3500, `${gap}ms`);
  assert.match(lastHeard(call), /^\[They said something/);
});

test("거듭 되물어도 알아듣지 못하면, 바로 끊지 않고 조금 더 기다려요", async (t) => {
  const call = await chatting(t, () => "Sorry, what was that?");
  for (let i = 0; i < 3; i += 1) {
    await call.noise(300);
    await call.pass(5000);
  }
  assert.equal(call.count("started"), 2);
  assert.equal(call.hasEnded, false);
});

test("작별 인사를 마치고 조용하면 끊고, 끊는 표시는 소리 내지 않아요", async (t) => {
  const call = await chatting(t, () => "Talk soon, bye! [hang up]");
  await call.says("I have to go");
  await call.pass(3000);
  assert.equal(call.hasEnded, false);
  await call.pass(2000);
  assert.equal(call.hasEnded, true);
  assert.deepEqual((await call.said).at(-1), { who: "friend", text: "Talk soon, bye!" });
});

test("작별 인사 뒤에 할 말이 남았으면 끊지 않고 들어요", async (t) => {
  const call = await chatting(t, (heard) =>
    heard.includes("wait") ? "Sure, what is it?" : "Talk soon, bye! [hang up]",
  );
  await call.says("I have to go");
  await call.pass(2500);
  await call.says("oh wait one more thing");
  await call.pass(4000);
  assert.equal(call.hasEnded, false);
  assert.equal(lastHeard(call), "oh wait one more thing");
});

test("상대가 끊으면 오간 말을 순서대로 돌려줘요", async (t) => {
  const call = await chatting(t, () => "Oh nice! What did you get?");
  await call.says("I went to the store");
  await call.pass(4000);
  await call.hangUp();
  assert.deepEqual(await call.said, [
    { who: "note", text: "[They just picked up the phone.]" },
    { who: "friend", text: "Hey! Got a minute?" },
    { who: "user", text: "I went to the store" },
    { who: "friend", text: "Oh nice! What did you get?" },
  ]);
});

test("끝내 받지 않은 전화에는 오간 말이 없어요", async (t) => {
  const call = new PretendCall(t, okay);
  await call.hangUp();
  assert.deepEqual(await call.said, []);
});

// ---- 서비스가 막힐 때 ----

test("답을 만들지 못하면 되묻고, 거듭 그러면 끊어요", async (t) => {
  const call = await chatting(t, () => new Error("busy"));
  await call.says("I went to the store");
  await call.pass(4000);
  assert.deepEqual(finished(call), ["Sorry, what was that?"]);
  await call.says("I went to the store");
  await call.pass(3000);
  assert.equal(call.hasEnded, true);
});

test("모델이 계속 듣겠다고만 하면 되물어요", async (t) => {
  const call = await chatting(t, () => "[listening]");
  await call.says("So yesterday I went to the");
  await call.pass(6000);
  assert.deepEqual(finished(call), ["Sorry, what was that?"]);
});

test("말하는 중에 목소리가 끊기면 들린 데까지만 기억해요", async (t) => {
  const call = await chatting(t, (heard) =>
    heard.includes("which") ? "The new one." : "I love that (silence) place.",
  );
  await call.says("I went to the store");
  await call.pass(4000);
  await call.says("which place?");
  await call.pass(2500);
  assert.equal(lastAsked(call).at(-2)?.content, "I love that—");
});

test("줄표에서 끊긴 말은 줄표를 하나만 붙여 기억해요", async (t) => {
  const call = await chatting(t, (heard) =>
    heard.includes("which") ? "The new one." : "I love that— (silence) wait, what?",
  );
  await call.says("I went to the store");
  await call.pass(4000);
  await call.says("which place?");
  await call.pass(2500);
  assert.equal(lastAsked(call).at(-2)?.content, "I love that—");
});
