import { setTimeout as later } from "node:timers/promises";
import type { Dialed, Phone, Ringing, TurnOnPhone } from "../calls/phone.ts";
import { domestic, phoneNumber } from "../group/phone-number.ts";
import { PhoneLine } from "./line.ts";

const RING_SECONDS = 30;
const CONNECT_WITHIN_MS = 10_000;
const FIRST_RETRY_MS = 1000;
const SLOWEST_RETRY_MS = 60_000;
/**
 * 번호 하나에는 연결 하나만 붙어요. 새 서버가 번호를 가져가면 이 코드로 끊기는데, 바로 다시 붙으면
 * 서로 뺏고 뺏겨요. 한참 뒤에도 켜져 있을 때만 되찾아요.
 */
const TAKEN_OVER = 4409;
const RETAKE_MS = 5 * 60_000;
/** 연결이 소리 없이 죽어도 알 방법이 없어서, 이만큼 지나면 새 연결로 갈아타요. */
const REFRESH_MS = 15 * 60_000;
/** 걸자마자 끊기면 끊겼다는 소식이 전화를 걸었다는 답보다 먼저 와요. 그래서 끊긴 선도 잠깐 둬요. */
const KEEP_ENDED_MS = 60_000;
/** 끊어 달라는 부탁이 닿지 않으면 전화가 계속 울리고, 받아도 아무 말이 없어요. 이만큼씩 기다렸다가 다시 해요. */
const CANCEL_AGAIN_MS = [500, 2000];

interface Options {
  apiKey: string;
  accountId: string;
  url?: string;
}

interface ControlMessage {
  event: string;
  callId: string;
  /** 끝난 까닭: completed, no-answer, busy, rejected, canceled, failed */
  status?: string;
  from?: string;
  mediaUrl?: string;
  callerIdRestricted?: boolean;
}

/** 한국AI통신으로 전화를 걸고 받아요. 우리가 먼저 연결하니 공개된 주소가 없어도 돼요. */
export function createPhones(options: Options): TurnOnPhone {
  return (number, onRing) => new FriendPhone(options, number, onRing);
}

class FriendPhone implements Phone {
  private readonly options: Options;
  private readonly url: string;
  private readonly number: string;
  private readonly onRing: (ringing: Ringing) => void;
  private readonly lines = new Map<string, PhoneLine>();
  private readonly refresh: NodeJS.Timeout;
  /** 열려 있는 연결. 전화가 오거나 상대가 받으면 여기로 알려 줘요. */
  private control: WebSocket | undefined;
  /** 열고 있는 연결 */
  private opening: WebSocket | undefined;
  private ready: PromiseWithResolvers<void> = Promise.withResolvers();
  private retry: NodeJS.Timeout | undefined;
  private retryMs = FIRST_RETRY_MS;
  /** 걸어 달라고 하고 아직 답을 받지 못한 전화의 수 */
  private dialing = 0;
  /** 끊어 달라고 하고 아직 답을 받지 못한 전화 */
  private readonly cancelling = new Set<Promise<void>>();
  private isTakenOver = false;
  private isOff = false;

  constructor(options: Options, number: string, onRing: (ringing: Ringing) => void) {
    this.options = options;
    this.url = options.url ?? "https://api.koreaaitel.com";
    this.number = domestic(number);
    this.onRing = onRing;
    this.connect();
    this.refresh = setInterval(() => {
      const isOnPhone = [...this.lines.values()].some((line) => !line.hasEnded);
      if (this.isConnected && !this.opening && !isOnPhone) this.connect();
    }, REFRESH_MS);
    this.refresh.unref();
  }

  get isConnected(): boolean {
    return this.control !== undefined;
  }

  async dial(to: string, { isRecorded }: { isRecorded: boolean }): Promise<Dialed> {
    // 상대가 받았다는 소식은 이 연결로 와요. 붙기 전에 걸면 놓쳐요.
    await this.whenReady();
    this.dialing += 1;
    try {
      const response = await this.request("calls", {
        To: domestic(to),
        From: this.number,
        Timeout: RING_SECONDS,
        // 빼고 보내면 콘솔에서 번호마다 정한 대로 녹음해요.
        Record: isRecorded,
      });
      const { callId, error } = (await response.json()) as { callId?: string; error?: string };
      if (!callId) throw new Error(`전화를 걸지 못했어요. ${response.status} ${error ?? ""}`);
      const line = this.lineOf(callId);
      if (this.isTakenOver || this.isOff) line.fail();
      return { id: callId, line };
    } finally {
      this.dialing -= 1;
    }
  }

  close(): void {
    this.isOff = true;
    clearInterval(this.refresh);
    clearTimeout(this.retry);
    this.failRinging();
    this.control?.close();
    this.opening?.close();
  }

  async settled(): Promise<void> {
    await Promise.all(this.cancelling);
  }

  private async whenReady(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("한국AI통신에 연결하지 못했어요. 키와 번호를 확인해 주세요.")),
        CONNECT_WITHIN_MS,
      );
    });
    await Promise.race([this.ready.promise, late]).finally(() => clearTimeout(timer));
  }

  /** 새 연결을 열어요. 쓰던 연결이 있으면 새 연결이 열린 뒤에 닫아서, 그사이에 오는 전화를 놓치지 않아요. */
  private connect(): void {
    clearTimeout(this.retry);
    const { accountId, apiKey } = this.options;
    const address = `${this.url.replace("http", "ws")}/v1/accounts/${accountId}/agent/listen?number=${this.number}`;
    const socket = new WebSocket(address, { headers: { authorization: `Bearer ${apiKey}` } });
    this.opening = socket;
    socket.onopen = () => {
      const old = this.control;
      this.control = socket;
      this.opening = undefined;
      this.isTakenOver = false;
      this.retryMs = FIRST_RETRY_MS;
      this.ready.resolve();
      old?.close();
    };
    socket.onmessage = ({ data }) => this.read(JSON.parse(String(data)));
    socket.onclose = ({ code }) => this.lose(socket, code);
    // Node는 한 번도 열리지 못한 연결에 close 없이 error만 알려요.
    socket.onerror = () => this.lose(socket);
  }

  private lose(socket: WebSocket, code?: number): void {
    if (socket === this.opening) {
      this.opening = undefined;
    } else if (socket === this.control) {
      this.control = undefined;
      this.ready = Promise.withResolvers();
    } else {
      // 갈아타면서 닫은 예전 연결이거나, 끊긴 것을 이미 알아요.
      return;
    }
    if (this.isOff || this.opening) return;
    let waitMs = this.retryMs;
    this.retryMs = Math.min(SLOWEST_RETRY_MS, this.retryMs * 2);
    if (code === TAKEN_OVER) {
      waitMs = RETAKE_MS;
      this.isTakenOver = true;
      this.failRinging();
    }
    this.retry = setTimeout(() => this.connect(), waitMs);
    this.retry.unref();
  }

  /** 상대가 받았다는 소식을 이제 못 들어요. 그대로 두면 받아도 아무 말이 없는 전화가 돼요. */
  private failRinging(): void {
    for (const line of this.lines.values()) if (line.isRinging) line.fail();
  }

  private read(message: ControlMessage): void {
    const { event, callId, mediaUrl, status } = message;
    if (event === "call.incoming" && mediaUrl) {
      this.onRing(this.ringing(message, mediaUrl));
    } else if (event === "call.outbound_ready" && mediaUrl) {
      // 꺼진 서버가 걸었거나, 걸렸다는 답을 우리가 못 받은 전화면 맡을 사람이 없어요. 말 없이 들고 있지 않고 끊어요.
      const isOurs = this.lines.has(callId) || this.dialing > 0;
      const line = this.lineOf(callId);
      // 끊어 달라는 부탁이 끝내 닿지 않은 전화를 상대가 받기도 해요.
      if (line.hasEnded) this.cancel(callId);
      else if (isOurs) line.connect(mediaUrl);
      else line.hangUp();
    } else if (event === "call.ended" || event === "call.failed") {
      const line = this.lineOf(callId);
      if (event === "call.failed" || status === "failed") line.hasFailed = true;
      line.end();
      setTimeout(() => this.lines.delete(callId), KEEP_ENDED_MS).unref();
    }
  }

  private ringing({ callId, from, callerIdRestricted }: ControlMessage, mediaUrl: string): Ringing {
    return {
      id: callId,
      from: callerIdRestricted ? null : readable(from),
      onGiveUp: (listener) => this.lineOf(callId).onHangUp(listener),
      accept: () => {
        const line = this.lineOf(callId);
        this.tell({ event: "call.accept", callId });
        line.connect(mediaUrl);
        return line;
      },
      decline: (because) => {
        const reason = because === "busy" ? "busy" : "rejected";
        this.tell({ event: "call.reject", callId, reason });
        this.lines.delete(callId);
      },
    };
  }

  /** 상대가 받았다는 소식이 전화를 걸었다는 답보다 먼저 올 수도 있어요. */
  private lineOf(callId: string): PhoneLine {
    const line = this.lines.get(callId) ?? new PhoneLine(() => this.cancel(callId));
    this.lines.set(callId, line);
    return line;
  }

  private cancel(callId: string): void {
    const cancelling = this.askToEnd(callId)
      .catch((error: Error) => console.error("울리던 전화를 끊지 못했어요:", error.message))
      .finally(() => this.cancelling.delete(cancelling));
    this.cancelling.add(cancelling);
  }

  private async askToEnd(callId: string): Promise<void> {
    const ask = () => this.request(`calls/${callId}`, { Status: "completed" });
    for (const waitMs of CANCEL_AGAIN_MS) {
      const isDone = await ask().then(
        ({ ok }) => ok,
        () => false,
      );
      if (isDone) return;
      await later(waitMs);
    }
    const { ok, status } = await ask();
    if (!ok) throw new Error(`사업자의 답은 ${status}이에요.`);
  }

  private tell(message: object): void {
    this.control?.send(JSON.stringify(message));
  }

  private request(path: string, body: object): Promise<Response> {
    const { accountId, apiKey } = this.options;
    return fetch(`${this.url}/v1/accounts/${accountId}/${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(CONNECT_WITHIN_MS),
    });
  }
}

/** 번호를 숨기고 걸면 숫자가 아닌 글이 오기도 해요. */
function readable(from = ""): string | null {
  try {
    return phoneNumber(from);
  } catch {
    return null;
  }
}
