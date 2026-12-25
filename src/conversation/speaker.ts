import { BYTES_PER_MS, type Line } from "./parts.ts";
import type { Reply } from "./reply.ts";

/**
 * 회선에 이만큼은 미리 보내 둬요. 네트워크가 잠깐 늦어도 소리가 끊기지 않고,
 * 끼어들면 회선에 남은 소리를 버리니 멈추는 것도 늦어지지 않아요.
 */
const AHEAD_MS = 400;

/** 답을 회선으로 내보내면서, 어디까지 들렸는지 알고 있어요. */
export class Speaker {
  /** 사용자가 끼어드는 것 같아서 잠깐 멈췄어요. */
  isHolding = false;
  private readonly line: Line;
  private reply: Reply | null = null;
  private hasStarted = false;
  private sentBytes = 0;
  /** 보낸 소리가 모두 재생되는 때예요. */
  private playedBy = 0;

  constructor(line: Line) {
    this.line = line;
  }

  start(reply: Reply): void {
    this.reply = reply;
    this.isHolding = false;
    this.hasStarted = false;
    this.sentBytes = 0;
    this.playedBy = 0;
  }

  /** 준비된 소리를 보내요. 이번에 첫소리가 나갔으면 true예요. */
  step(now: number): boolean {
    if (!this.reply || this.isHolding) return false;
    const from = Math.max(this.playedBy, now);
    const room = Math.floor(now + AHEAD_MS - from) * BYTES_PER_MS;
    const audio = this.reply.audio.subarray(this.sentBytes, this.sentBytes + Math.max(0, room));
    if (!audio.length) return false;
    this.line.play(audio);
    this.sentBytes += audio.length;
    this.playedBy = from + audio.length / BYTES_PER_MS;
    const isFirst = !this.hasStarted;
    this.hasStarted = true;
    return isFirst;
  }

  heardMs(now: number): number {
    return this.sentBytes / BYTES_PER_MS - Math.max(0, this.playedBy - now);
  }

  hasFinished(now: number): boolean {
    const { reply } = this;
    return !!reply?.complete && this.sentBytes === reply.audio.length && this.playedBy <= now;
  }

  /** 잠깐 멈춰요. 이어 말할 때는 끊긴 낱말의 처음부터 다시 말해요. */
  hold(now: number): void {
    if (!this.reply || this.isHolding) return;
    const from = this.reply.wordStartAt(this.heardMs(now));
    this.line.clear();
    this.isHolding = true;
    this.sentBytes = Math.floor(from) * BYTES_PER_MS;
    this.playedBy = now;
  }

  resume(): void {
    this.isHolding = false;
  }

  /** 말을 그만두고, 그때까지 들린 길이를 알려 줘요. */
  stop(now: number): number {
    const heardMs = this.heardMs(now);
    if (!this.isHolding) this.line.clear();
    this.reply = null;
    this.isHolding = false;
    return heardMs;
  }
}
