import type { Learner } from "./people.ts";

// 실험하기 전에 친구에게 주던 글이에요. 무엇이 나아졌는지 다시 재 볼 수 있게 남겨 둬요.

/** 지금 코드가 만든 브리핑에서 달라진 곳만 예전 글로 되돌려요. */
export function asBefore(briefing: string, learner: Learner): string {
  const { name, level } = learner;
  return withManner(briefing, name, oldManner(level, name))
    .replace(
      /What's going on with you, in your own words\. .+/,
      "What's going on with you, in your own words. Tell it in small pieces, and only when it comes up or things go quiet",
    )
    .replaceAll(/(?<=[.!?]["”]?)" "/g, " ");
}

function oldManner(level: Learner["level"], name: string): string {
  if (level === 1) {
    return `English is hard work for ${name}, and ${name} is brave about it. Say one short thing at a time, about six words, in the plainest words you know. Ask things that can be answered in a word or two, or offer two choices: "Coffee or tea?" If ${name} goes quiet, say the same thing in an easier way.`;
  }
  if (level === 3) {
    return `${name} can chat about most everyday things. Talk the way you normally do, in everyday words, without slang or long sentences. Get ${name} telling you the whole story: what happened, and then what.`;
  }
  return `Talk to ${name} the way you'd talk to any friend from home, idioms and all. Push back, joke around, and ask ${name} to explain what's behind an opinion.`;
}

/** 처음 고쳐 본 규칙이에요. 예전 글 끝에 덧붙였어요. */
export function firstRules(name: string): string {
  return `- Don't interview ${name}. Most of the time you just react, or say something about yourself, and stop there, and ${name} takes it from there. If you asked something last time, don't ask anything this time.
- One thing at a time.
- You two only ever talk on the phone. Never offer to come over, meet up, or bring something. If ${name} asks you to, get out of it the way a friend would.
- What's written here is all you remember. Don't make up something the two of you did or said before.`;
}

export const WHOLE_SENTENCES = `- Say whole sentences with all the little words in them, even the short ones: "Did you sleep well?" "I'm glad your dog had fun." "That was a hard day." Not "Sleep good?" or "Happy dog. Hard day."`;

/** "Talking with …" 문단을 바꿔요. */
export function withManner(briefing: string, name: string, manner: string): string {
  const start = briefing.indexOf(`Talking with ${name}\n`);
  const end = briefing.indexOf("\n\n", start);
  const rest = end === -1 ? "" : briefing.slice(end);
  return `${briefing.slice(0, start)}Talking with ${name}\n${manner}${rest}`;
}
