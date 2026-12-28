import type { Heard, PhoneAudio } from "../conversation/parts.ts";
import type { CallLine, Dialed, Phone, Ringing } from "./phone.ts";
import type { Senses } from "./talk.ts";

/** 전화기에 대고 한 말소리만큼 큰 소리 */
const LOUD = 0x20;

/** 테스트에서 받고 끊을 수 있는 선이에요. */
export class PretendLine implements CallLine {
  hasEnded = false;
  hasFailed = false;
  private isPickedUp = false;
  private tellPickedUp = () => {};
  private tellHungUp = () => {};
  private tellAudio: (audio: PhoneAudio) => void = () => {};

  onPickUp(listener: () => void): void {
    this.tellPickedUp = listener;
    if (this.isPickedUp) queueMicrotask(listener);
  }

  onHangUp(listener: () => void): void {
    this.tellHungUp = listener;
    if (this.hasEnded) queueMicrotask(listener);
  }

  onAudio(listener: (audio: PhoneAudio) => void): void {
    this.tellAudio = listener;
  }

  play(): void {}
  clear(): void {}

  /** 사용자가 말소리를 내요. 소리 없이 온 글은 사용자의 말로 치지 않아요. */
  makeSound(): void {
    this.tellAudio(new Uint8Array(160).fill(LOUD));
  }

  pickUp(): void {
    this.isPickedUp = true;
    this.tellPickedUp();
  }

  hangUp(): void {
    this.hasEnded = true;
    this.tellHungUp();
  }
}

/** 건 전화와, 걸려 온 전화에 어떻게 답했는지 기억하는 전화기예요. */
export class PretendPhone implements Phone {
  readonly dialed: { to: string; isRecorded: boolean; line: PretendLine }[] = [];
  readonly answers: ("accepted" | "stranger" | "busy")[] = [];
  readonly answered: PretendLine[] = [];
  isOn = true;
  isConnected = true;
  /** 끊어 달라는 부탁이 사업자에게 닿기까지 */
  hangingUp: Promise<void> = Promise.resolve();
  private readonly onRing: (ringing: Ringing) => void;

  constructor(onRing: (ringing: Ringing) => void) {
    this.onRing = onRing;
  }

  async dial(to: string, { isRecorded }: { isRecorded: boolean }): Promise<Dialed> {
    const line = new PretendLine();
    this.dialed.push({ to, isRecorded, line });
    return { id: `out-${crypto.randomUUID()}`, line };
  }

  /** 전화를 걸어 와요. giveUp은 친구가 받기 전에 끊어요. */
  ring(from: string | null): { giveUp: () => void } {
    let giveUp = () => {};
    this.onRing({
      id: `in-${crypto.randomUUID()}`,
      from,
      onGiveUp: (listener) => {
        giveUp = listener;
      },
      accept: () => {
        const line = new PretendLine();
        this.answers.push("accepted");
        this.answered.push(line);
        return line;
      },
      decline: (because) => {
        this.answers.push(because);
      },
    });
    return { giveUp: () => giveUp() };
  }

  close(): void {
    this.isOn = false;
  }

  settled(): Promise<void> {
    return this.hangingUp;
  }
}

/** 정해 둔 말을 하는 친구의 귀, 머리, 목소리예요. */
export class PretendSenses implements Senses {
  /** 친구가 답할 때마다 받은 마지막 말 */
  readonly asked: string[] = [];
  isClosed = false;
  private readonly answer: (heard: string) => string;
  private onHeard: (heard: Heard) => void = () => {};
  private unsettled = "";

  constructor(answer: (heard: string) => string) {
    this.answer = answer;
  }

  readonly ears = {
    listen: (onHeard: (heard: Heard) => void) => {
      this.onHeard = onHeard;
      const settle = () => {
        const text = this.unsettled;
        this.unsettled = "";
        onHeard({ text, finished: true, settled: true });
      };
      return { hear: () => {}, settle, close: () => {} };
    },
  };

  readonly brain = {
    answer: (messages: { content: string }[]) => {
      const heard = messages.at(-1)?.content ?? "";
      this.asked.push(heard);
      return only(this.answer(heard));
    },
  };

  readonly voice = {
    async *speak(sentences: AsyncIterable<string>) {
      for await (const text of sentences) {
        const audio: PhoneAudio = new Uint8Array(400);
        yield { audio, words: text.split(" ").map((word) => ({ text: word, endsAtMs: 50 })) };
      }
    },
  };

  hears(text: string): void {
    this.unsettled = text;
    this.onHeard({ text, finished: true, settled: false });
  }

  close(): void {
    this.isClosed = true;
  }
}

async function* only(text: string): AsyncIterable<string> {
  yield text;
}
