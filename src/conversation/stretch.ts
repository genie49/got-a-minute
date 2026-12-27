import { LOUDNESS } from "./loudness.ts";
import { BYTES_PER_MS, type PhoneAudio, type Spoken, type Voice } from "./parts.ts";

// 목소리 모델(Eleven v4 Turbo)에는 빠르기를 정하는 방법이 없어요. 그래서 나온 소리를 높낮이는 그대로 두고
// 늘려요. 짧은 조각을 조금씩 겹쳐 이으면서, 물결이 가장 잘 맞는 곳을 찾아 붙이는 방법(WSOLA)이에요.

/** 조각 하나가 새로 채우는 길이. 다음 조각과 겹치는 길이이기도 해요. */
const HOP = 15 * BYTES_PER_MS;
/** 가장 낮은 목소리(80Hz)도 한 물결이 들어가야 맞는 곳을 찾을 수 있어요. */
const SEARCH = 12.5 * BYTES_PER_MS;

/** 말을 시작할 때마다 percent를 물어봐서 그 빠르기로 말하는 목소리예요. 100이면 원래 소리 그대로예요. */
export function paced(voice: Voice, percent: () => number): Voice {
  return {
    async *speak(sentences, signal): AsyncIterable<Spoken> {
      const speed = percent() / 100;
      if (speed === 1) {
        yield* voice.speak(sentences, signal);
        return;
      }
      const stretcher = new Stretcher(speed);
      for await (const { audio, words } of voice.speak(sentences, signal)) {
        yield {
          audio: stretcher.push(audio),
          words: words.map(({ text, endsAtMs }) => ({ text, endsAtMs: endsAtMs / speed })),
        };
      }
      yield { audio: stretcher.end(), words: [] };
    },
  };
}

class Stretcher {
  private readonly speed: number;
  private readonly input: number[] = [];
  /** 앞 조각에서 이어질 소리. 다음 조각과 겹쳐요. */
  private tail: number[] | undefined;
  private frames = 0;

  constructor(speed: number) {
    this.speed = speed;
  }

  push(audio: PhoneAudio): PhoneAudio {
    for (const byte of audio) this.input.push(decode(byte));
    return this.stretch();
  }

  end(): PhoneAudio {
    const made = this.frames * HOP;
    const length = Math.round(this.input.length / this.speed);
    for (let i = 0; i < 2 * (HOP + SEARCH); i += 1) this.input.push(0);
    return this.stretch().subarray(0, length - made);
  }

  private stretch(): PhoneAudio {
    const made: number[] = [];
    for (;;) {
      const around = Math.round(this.frames * HOP * this.speed);
      if (around + SEARCH + 2 * HOP > this.input.length) return Uint8Array.from(made);
      const { tail } = this;
      const from = tail ? this.bestNear(around, tail) : 0;
      for (let i = 0; i < HOP; i += 1) {
        const next = this.input[from + i] ?? 0;
        const share = i / HOP;
        made.push(encode(tail ? (tail[i] ?? 0) * (1 - share) + next * share : next));
      }
      this.tail = this.input.slice(from + HOP, from + 2 * HOP);
      this.frames += 1;
    }
  }

  /** 앞 조각에서 이어질 소리와 물결이 가장 닮은 곳이에요. */
  private bestNear(around: number, tail: number[]): number {
    let best = around;
    let bestLikeness = this.likeness(around, tail);
    for (let from = Math.max(0, around - SEARCH); from <= around + SEARCH; from += 1) {
      const likeness = this.likeness(from, tail);
      if (likeness > bestLikeness) {
        best = from;
        bestLikeness = likeness;
      }
    }
    return best;
  }

  private likeness(from: number, tail: number[]): number {
    let product = 0;
    let power = 1;
    for (let i = 0; i < HOP; i += 1) {
      const sample = this.input[from + i] ?? 0;
      product += sample * (tail[i] ?? 0);
      power += sample * sample;
    }
    return product / Math.sqrt(power);
  }
}

function decode(byte: number): number {
  const loudness = LOUDNESS[byte] ?? 0;
  return byte & 0x80 ? loudness : -loudness;
}

function encode(sample: number): number {
  const size = Math.min(Math.abs(Math.round(sample)), 32_635) + 0x84;
  const exponent = Math.floor(Math.log2(size)) - 7;
  const bits = (sample < 0 ? 0x80 : 0) | (exponent << 4) | ((size >> (exponent + 3)) & 0x0f);
  return ~bits & 0xff;
}
