import type { TestContext } from "node:test";

/** 진짜 서버에 닿지 않는 연결이에요. 서버가 할 일은 시험이 대신 해요. */
export class PretendSocket {
  static readonly OPEN = 1;
  readyState = 0;
  /** 우리가 서버로 보낸 것 */
  readonly sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  send(message: string): void {
    this.sent.push(JSON.parse(message));
  }

  /** Node는 아직 열고 있는 연결을 닫으면 close는 알리지 않고, 닫는 도중에 error를 알려요. */
  close(): void {
    if (this.readyState === 3) return;
    const wasOpen = this.readyState === PretendSocket.OPEN;
    if (!wasOpen) this.onerror?.();
    this.readyState = 3;
    if (wasOpen) this.onclose?.();
  }

  /** 서버가 연결을 받아요. */
  accept(): void {
    this.readyState = PretendSocket.OPEN;
    this.onopen?.();
  }

  /** 서버가 연결을 받지 않아요. Node는 한 번도 열리지 못한 연결에 close 없이 error만 알려요. */
  refuse(): void {
    this.onerror?.();
  }

  /** 서버가 이 글을 보내요. */
  gets(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

/** 시험하는 동안 여는 연결을 연 순서대로 모아요. */
export function pretendSockets(t: TestContext): PretendSocket[] {
  const sockets: PretendSocket[] = [];
  const real = globalThis.WebSocket;
  const pretend = class extends PretendSocket {
    constructor() {
      super();
      sockets.push(this);
    }
  };
  globalThis.WebSocket = pretend as unknown as typeof WebSocket;
  t.after(() => {
    globalThis.WebSocket = real;
  });
  return sockets;
}
