import type { Message } from "../conversation/parts.ts";

/** people.talk_speed가 받는 폭이에요. 이보다 늘리면 소리가 뭉개져요. */
export const SLOWEST = 60;
export const FASTEST = 120;
/** 한 번 부탁하면 이만큼 달라져요. 귀로 바로 알 수 있는 만큼이에요. */
const STEP = 10;

const SLOWER =
  /\bslow(er)? down\b|\b(speak|talk|say|go)\b[^.?!]{0,20}\bslow(er|ly)\b|\bmore slowly\b|\btoo fast\b|천천히|(너무|말이|좀) ?빨라|(너무|말이) ?빠르/i;
const FASTER =
  /\b(speak|talk|go)\b[^.?!]{0,15}\bfaster\b|\btoo slow(ly)?\b|(더|좀) ?빨리 말|너무 느려/i;

export const asksSlower = (said: string): boolean => SLOWER.test(said);

/** 통화에서 부탁한 만큼 빠르기를 바꿔요. 같은 말에 답을 다시 만들기도 해서, 매번 처음부터 셈해요. */
export function paceAfter(start: number, messages: Message[]): number {
  let pace = start;
  for (const { role, content } of messages) {
    if (role !== "user") continue;
    if (SLOWER.test(content)) pace = Math.max(SLOWEST, pace - STEP);
    else if (FASTER.test(content)) pace = Math.min(FASTEST, pace + STEP);
  }
  return pace;
}
