import type { Brain, Message, SpokenWord, Voice } from "./parts.ts";
import { isListening, withoutEmphasis, withoutHangUp } from "./signs.ts";

const SENTENCE = /.*?[.!?…]+["'”’)]*\s+/gsu;

/** 친구의 답 하나예요. 만들기 시작하면 글이 나오는 대로 한 문장씩 목소리로 바꿔 모아 둬요. */
export class Reply {
  /** 사용자가 한 어떤 말에 대한 답인지예요. */
  readonly to: string;
  audio: Uint8Array = new Uint8Array();
  /** 목소리까지 다 만들었거나, 더 만들 수 없게 됐어요. */
  complete = false;
  /** 상대가 아직 말을 못 끝낸 것 같아서, 답하지 않고 더 듣기로 했어요. */
  keepsListening = false;
  /** 이 말을 마치면 전화를 끊어요. */
  hangsUp = false;
  /** 만들다가 난 오류예요. */
  error: unknown = null;
  private readonly words: SpokenWord[] = [];
  private written = "";
  private readonly aborted = new AbortController();

  constructor(brain: Brain, voice: Voice, messages: Message[], to: string) {
    this.to = to;
    void this.make(brain, voice, messages);
  }

  get text(): string {
    return this.written.trim();
  }

  /** 지금 말하기 시작할 수 있어요. */
  get isReady(): boolean {
    return this.audio.length > 0 || (this.complete && this.hangsUp);
  }

  /** 할 말이 있어야 하는데 아무 소리도 만들지 못했어요. */
  get hasFailed(): boolean {
    return this.complete && !this.isReady && !this.keepsListening;
  }

  /** 소리가 이만큼 나갔을 때 끝까지 들린 낱말들이에요. */
  textHeardBy(ms: number): string {
    const heard = this.words.filter((word) => word.endsAtMs <= ms);
    return heard.map((word) => word.text).join(" ");
  }

  /** 이때 말하던 낱말이 시작된 곳이에요. */
  wordStartAt(ms: number): number {
    return this.words.findLast((word) => word.endsAtMs <= ms)?.endsAtMs ?? 0;
  }

  abandon(): void {
    this.aborted.abort();
  }

  private async make(brain: Brain, voice: Voice, messages: Message[]): Promise<void> {
    const { signal } = this.aborted;
    try {
      const sentences = this.sentences(brain.answer(messages, signal));
      for await (const { audio, words } of voice.speak(sentences, signal)) {
        this.audio = Buffer.concat([this.audio, audio]);
        this.words.push(...words);
      }
    } catch (error) {
      if (!signal.aborted) this.error = error;
    }
    this.complete = true;
  }

  /** 다 쓸 때까지 기다리지 않고, 문장이 끝날 때마다 바로 목소리로 넘겨요. */
  private async *sentences(pieces: AsyncIterable<string>): AsyncIterable<string> {
    let rest = "";
    for await (const piece of pieces) {
      rest += withoutEmphasis(piece).replaceAll("\n", " ");
      const ended = rest.match(SENTENCE) ?? [];
      rest = rest.slice(ended.join("").length);
      for (const sentence of ended) yield* this.sayable(sentence);
      if (this.keepsListening) return;
    }
    yield* this.sayable(rest);
  }

  private *sayable(sentence: string): Iterable<string> {
    if (!this.written && isListening(sentence)) this.keepsListening = true;
    if (this.keepsListening) return;
    const spoken = withoutHangUp(sentence);
    if (spoken !== sentence) this.hangsUp = true;
    if (!spoken.trim()) return;
    this.written += spoken;
    yield spoken;
  }
}
