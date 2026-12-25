// 모델과 주고받는 표시예요. 친구가 누구인지와 상관없이 전화로 이야기할 때는 늘 필요해요.

/** 전화에서 일어난 일을 모델에 알려 주는 말 */
export const PICKED_UP = "[They just picked up the phone.]";
export const CALLED_YOU = "[They just called you, and you picked up.]";
export const QUIET = "[Neither of you has said anything for a while.]";
export const MISSED = "[They said something, but you couldn't make it out. Ask what they said.]";
export const STUCK = "[They got stuck there and went quiet. Help them out.]";

/** 상대가 말을 못 끝낸 것 같을 때 모델이 답 대신 쓰는 표시 */
const LISTENING = /^\W*listening\W*(?:$|\])/i;
/** 이 말을 마치면 전화를 끊겠다는 표시 */
const HANG_UP = /\[\s*hang(?:s|ing)?[ -]up\s*\]/gi;

const WAIT = `- Your friend often stops in the middle of a sentence to look for a word, and you get what they have said so far. If it sounds like they haven't finished, answer only [listening] and they will go on. For example: "My sister wants to", "I think-", "그 뭐지?"`;
const ALWAYS = `- A line in square brackets is not something your friend said. It tells you what just happened on the call. When it says they got stuck, say the word you think they were looking for, or ask about it.
- When one of your own lines ends with a dash (—), your friend started talking there and never heard the rest. Go with what they said. Come back to your point only if it still matters.
- When your friend has to go, or says bye or good night, say a quick goodbye and end that line with [hang up]. That ends the call.`;

/** 거들 차례에도 기다리는 방법을 알려 주면, 가끔은 거들지 않고 더 기다리겠다고 해요. */
export function callRules(canWait: boolean): string {
  return ["How the phone call reaches you", ...(canWait ? [WAIT] : []), ALWAYS].join("\n");
}

export function isListening(answer: string): boolean {
  return LISTENING.test(answer);
}

export function withoutHangUp(text: string): string {
  return text.replace(HANG_UP, "");
}

/** 글에서만 쓰는 강조 표시를 빼요. 그대로 두면 목소리가 어색해져요. */
export function withoutEmphasis(text: string): string {
  return text.replaceAll("*", "");
}
