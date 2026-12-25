// 대화를 이루는 바깥 부품의 모양이에요. 전화 사업자나 모델이 바뀌면 어댑터만 갈아 끼워요.

/** 전화가 쓰는 형식 그대로인 소리예요. G.711 μ-law, 8kHz, 모노라서 1ms가 8바이트예요. */
export type PhoneAudio = Uint8Array;
export const BYTES_PER_MS = 8;

export interface Line {
  onPickUp(listener: () => void): void;
  onAudio(listener: (audio: PhoneAudio) => void): void;
  /** 상대가 끊었거나, 끝내 받지 않았어요. */
  onHangUp(listener: () => void): void;
  /** 받은 순서대로 이어서 실제 속도로 재생해요. 미리 보내 둬도 돼요. */
  play(audio: PhoneAudio): void;
  /** 아직 재생하지 않은 소리를 모두 버려요. */
  clear(): void;
  hangUp(): void;
}

export interface Heard {
  /** 이번 구간에서 지금까지 들은 말 전체예요. 확정되기 전에는 앞부분도 바뀔 수 있어요. */
  text: string;
  /** 문장을 끝맺은 것처럼 들려요. */
  finished: boolean;
  /** true면 이 구간의 글이 확정됐고, 다음 말부터는 새 구간이에요. 빈 글이면 그 전에 온 글을 믿어요. */
  settled: boolean;
}

export interface Ears {
  /** onLost는 다시 연결해도 더는 들을 수 없을 때 한 번 불러요. */
  listen(onHeard: (heard: Heard) => void, onLost: (error: Error) => void): Listening;
}

export interface Listening {
  hear(audio: PhoneAudio): void;
  /** 지금까지 들은 말을 확정해 달라고 해요. 대개 곧 settled가 true인 Heard가 오지만, 늦거나 안 올 수도 있어요. */
  settle(): void;
  close(): void;
}

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Brain {
  /** 답을 쓰는 대로 조각조각 내보내요. */
  answer(messages: Message[], signal: AbortSignal): AsyncIterable<string>;
}

export interface SpokenWord {
  text: string;
  /** 이번 답의 소리가 시작된 때부터 이 낱말이 끝날 때까지의 시간이에요. */
  endsAtMs: number;
}

export interface Spoken {
  audio: PhoneAudio;
  /** 이 조각에서 말하기를 마친 낱말이에요. */
  words: SpokenWord[];
}

export interface Voice {
  /** 문장을 받는 대로 목소리로 바꿔 내보내요. */
  speak(sentences: AsyncIterable<string>, signal: AbortSignal): AsyncIterable<Spoken>;
}
