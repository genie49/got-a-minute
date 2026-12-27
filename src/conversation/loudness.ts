import type { PhoneAudio } from "./parts.ts";

/** 이보다 작으면 아무도 말하지 않은 거예요. 전화 말소리는 작아도 이 몇 배는 돼요. */
const FAINTEST_VOICE = 200;
/** 말소리는 주변 소음보다 이만큼은 커요. */
const ABOVE_NOISE = 3;
/** 주변이 시끄러워지면 소음의 기준도 몇 초에 걸쳐 따라 올라가요. */
const NOISE_RISE = 0.003;
/** 낱말 사이의 짧은 틈은 말이 이어진 것으로 봐요. "Wait, wait"처럼 끼어들 때도 이만큼은 비어요. */
const WORD_GAP_MS = 300;
/** 말하다가 숨을 고르는 틈이에요. 이보다 길게 조용하면 새로 말을 시작한 것으로 봐요. */
const BREATH_MS = 800;
/**
 * 옆 사람의 말처럼 멀리서 난 소리는 평소 목소리의 이만큼도 안 돼요. 실제 통화에서 멀리서 난 소리는
 * 커도 0.14배였고, 전화기에 대고 한 말은 작아도 0.24배였어요.
 */
const FAR_AWAY = 0.2;
/** 평소 목소리의 크기는 말할 때마다 이만큼씩 따라가요. 스피커폰으로 바꾸면 갑자기 작아지기도 해요. */
const GETTING_USED = 0.4;

/** μ-law 한 바이트가 나타내는 소리의 크기예요. */
export const LOUDNESS = Float64Array.from({ length: 256 }, (_, byte) => {
  const bits = ~byte & 0xff;
  return ((((bits & 0x0f) << 3) + 0x84) << ((bits & 0x70) >> 4)) - 0x84;
});

export function loudnessOf(audio: PhoneAudio): number {
  let sum = 0;
  for (const byte of audio) sum += LOUDNESS[byte] ?? 0;
  return sum / audio.length;
}

/**
 * 받아쓴 글은 소리보다 늦게 와요. 말을 멈춘 때와 말이 겹친 때를 바로 알려고 소리의 크기도 직접 봐요.
 */
export class Loudness {
  /** 말소리가 마지막으로 들린 때 */
  lastAt = Number.NEGATIVE_INFINITY;
  /** 그 말소리가 끊기지 않고 이어지기 시작한 때 */
  since = Number.NEGATIVE_INFINITY;
  /** 조용하다가 다시 소리가 나기 시작한 때. 낱말과 숨 사이의 틈은 넘어가요. */
  brokeSilenceAt = Number.NEGATIVE_INFINITY;
  /** 이번 구간에서 가장 컸던 소리 */
  loudest = 0;
  private noise = FAINTEST_VOICE;
  /** 사용자가 평소에 말하는 소리의 크기 */
  private usual = FAINTEST_VOICE;

  hear(audio: PhoneAudio, now: number): void {
    const level = loudnessOf(audio);
    this.loudest = Math.max(this.loudest, level);
    this.noise = level < this.noise ? level : this.noise + (level - this.noise) * NOISE_RISE;
    if (level < FAINTEST_VOICE || level < this.noise * ABOVE_NOISE) return;
    if (now - this.lastAt > WORD_GAP_MS) this.since = now;
    if (now - this.lastAt > BREATH_MS) this.brokeSilenceAt = now;
    this.lastAt = now;
  }

  /** 새 구간을 시작하고, 지난 구간에서 가장 컸던 소리를 알려 줘요. */
  startOver(): number {
    const { loudest } = this;
    this.loudest = 0;
    return loudest;
  }

  /** 사용자가 이만한 크기로 말했어요. */
  getUsedTo(loudest: number): void {
    this.usual += (loudest - this.usual) * GETTING_USED;
  }

  /** 전화기에 대고 한 말로 보기에는 너무 작은지예요. */
  isFarAway(loudest: number): boolean {
    return loudest < this.usual * FAR_AWAY;
  }

  /** 지금 끊기지 않고 이어지는 말소리의 길이예요. 말이 멈췄으면 0이에요. */
  runningMs(now: number): number {
    return now - this.lastAt > WORD_GAP_MS ? 0 : this.lastAt - this.since;
  }
}
