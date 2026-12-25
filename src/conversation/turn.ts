import type { Heard } from "./parts.ts";
import { CALLED_YOU, PICKED_UP, STUCK } from "./signs.ts";
import { sameWords, wordsIn } from "./turn-taking.ts";

/** 오간 말 한 줄이에요. note는 말이 아니라 통화에서 일어난 일이에요. */
export interface Said {
  who: "friend" | "user" | "note";
  text: string;
}

/** 친구가 이제 답할 차례인 것이에요. 사용자가 한 말이나 통화에서 일어난 일이 담겨요. */
export class Turn {
  /** 통화에서 일어난 일 */
  readonly note: string;
  /** 문장을 끝맺은 것처럼 들려요. */
  finished = false;
  /** 글이 마지막으로 온 때 */
  heardAt = Number.NEGATIVE_INFINITY;
  /** 낱말이 마지막으로 바뀐 때 */
  changedAt = Number.NEGATIVE_INFINITY;
  /** 문장 중간에 막혀서 한참 조용해요. 말을 이으면 풀려요. */
  isStuck = false;
  private settled = "";
  /** 아직 바뀔 수 있는 말 */
  private fresh = "";
  /** 맞장구로 듣고 넘긴 말 */
  private passed = "";

  constructor(note = "") {
    this.note = note;
  }

  get text(): string {
    return `${this.settled} ${this.fresh}`.trim();
  }

  get hasWords(): boolean {
    return !sameWords(this.text, this.passed);
  }

  get needsAnswer(): boolean {
    return this.note !== "" || this.hasWords;
  }

  /** 전화가 이어지자마자 한 "여보세요?" 같은 말뿐인지예요. 두 낱말까지는 그렇게 봐요. */
  get isOnlyHello(): boolean {
    const isOpening = this.note === PICKED_UP || this.note === CALLED_YOU;
    return isOpening && wordsIn(this.text).length <= 2;
  }

  /** 아직 확정되지 않은 말이 있는지 */
  get isOpen(): boolean {
    return this.fresh !== "";
  }

  /** 이번 구간에서 믿기로 한 글을 돌려줘요. */
  hear(heard: Heard, now: number): string {
    const text = heard.text || (heard.settled ? this.fresh : "");
    if (!sameWords(this.fresh, text)) {
      this.changedAt = now;
      this.isStuck = false;
    }
    this.heardAt = now;
    this.fresh = text;
    if (heard.text) this.finished = heard.finished;
    if (heard.settled) {
      this.settled = this.text;
      this.fresh = "";
    }
    return text;
  }

  passOver(): void {
    this.passed = this.text;
  }

  /** 답하려고 했던 말에 새로 들은 말을 이어 붙여요. */
  continuedBy(next: Turn): Turn {
    const whole = new Turn(this.note);
    whole.settled = `${this.text} ${next.settled}`.trim();
    whole.fresh = next.fresh;
    whole.finished = next.text ? next.finished : this.finished;
    whole.heardAt = Math.max(this.heardAt, next.heardAt);
    whole.changedAt = Math.max(this.changedAt, next.changedAt);
    return whole;
  }

  said(): Said[] {
    // 받으면서 한 "여보세요?"는 매번 다른 말로 적혀요. 그대로 전하면 친구가 하지도 않은 말을 되물어요.
    const words = this.isOnlyHello ? "" : this.text;
    const said: Said[] = [
      { who: "note", text: this.note },
      { who: "user", text: words },
      { who: "note", text: this.isStuck ? STUCK : "" },
    ];
    return said.filter(({ text }) => text);
  }
}
