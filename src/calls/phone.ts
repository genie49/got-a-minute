import type { Line } from "../conversation/parts.ts";

export interface CallLine extends Line {
  /** 상대가 받지 않아서가 아니라, 사업자나 우리 쪽 문제로 이어지지 못해서 끊겼어요. */
  readonly hasFailed: boolean;
}

/** 우리가 건 전화예요. 상대가 받지 않으면 선이 그냥 끊겨요. */
export interface Dialed {
  /** 전화 사업자가 붙인 이름 */
  id: string;
  line: CallLine;
}

/** 걸려 와서 울리고 있는 전화예요. 몇 초 안에 받거나 거절해야 해요. */
export interface Ringing {
  id: string;
  /** 번호를 숨기고 걸면 없어요. */
  from: string | null;
  /** 받기 전에 상대가 끊으면 알려 줘요. */
  onGiveUp(listener: () => void): void;
  accept(): CallLine;
  decline(because: "stranger" | "busy"): void;
}

/** 친구 한 명의 전화기예요. */
export interface Phone {
  /** 지금 걸면 상대가 받았는지 알 수 있어요. */
  readonly isConnected: boolean;
  dial(to: string, options: { isRecorded: boolean }): Promise<Dialed>;
  /** 전화기를 꺼요. 아직 울리는 전화는 끊고, 하고 있던 통화는 끊지 않아요. */
  close(): void;
  /** 전화를 끊어 달라고 한 부탁이 모두 사업자에게 닿을 때까지 기다려요. */
  settled(): Promise<void>;
}

export type TurnOnPhone = (number: string, onRing: (ringing: Ringing) => void) => Phone;
