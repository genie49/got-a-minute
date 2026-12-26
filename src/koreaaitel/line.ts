import type { CallLine } from "../calls/phone.ts";
import type { PhoneAudio } from "../conversation/parts.ts";

interface MediaMessage {
  event: string;
  media?: { payload: string };
}

/** 통화 한 통의 소리가 오가는 선이에요. 소리는 받은 그대로 20ms씩 와요. */
export class PhoneLine implements CallLine {
  /** 소리가 이어지기 전에 전화를 끊는 방법이에요. 이어진 뒤에는 소리 연결만 닫으면 끊겨요. */
  private readonly cancel: () => void;
  hasEnded = false;
  hasFailed = false;
  private media: WebSocket | undefined;
  private isMediaOpen = false;
  private isPickedUp = false;
  private tellPickedUp: () => void = () => {};
  private tellAudio: (audio: PhoneAudio) => void = () => {};
  private tellHungUp: () => void = () => {};

  constructor(cancel: () => void) {
    this.cancel = cancel;
  }

  /** 상대가 아직 받지 않았어요. */
  get isRinging(): boolean {
    return !this.media && !this.hasEnded;
  }

  onPickUp(listener: () => void): void {
    this.tellPickedUp = listener;
    if (this.isPickedUp) queueMicrotask(listener);
  }

  onAudio(listener: (audio: PhoneAudio) => void): void {
    this.tellAudio = listener;
  }

  onHangUp(listener: () => void): void {
    this.tellHungUp = listener;
    if (this.hasEnded) queueMicrotask(listener);
  }

  play(audio: PhoneAudio): void {
    this.send({ event: "media", media: { payload: Buffer.from(audio).toString("base64") } });
  }

  clear(): void {
    this.send({ event: "clear" });
  }

  hangUp(): void {
    if (!this.hasEnded && !this.isMediaOpen) this.cancel();
    // Node는 아직 열고 있는 연결을 닫으면 그 자리에서 error를 알려요. 먼저 끝내 두지 않으면 다시 끊으러 와요.
    this.end();
    this.media?.close();
  }

  /** 이 전화는 이을 수 없게 됐어요. */
  fail(): void {
    this.hasFailed = true;
    this.hangUp();
  }

  /** 사업자가 알려 준 주소로 소리를 이어요. */
  connect(url: string): void {
    if (this.hasEnded || this.media) return;
    const media = new WebSocket(url);
    this.media = media;
    media.onopen = () => {
      this.isMediaOpen = true;
    };
    media.onmessage = ({ data }) => this.read(JSON.parse(String(data)));
    media.onclose = () => this.end();
    // 한 번도 열리지 못하면 close 없이 error만 와요. 상대는 벌써 받았으니 말 없는 전화를 끊어 줘요.
    media.onerror = () => {
      if (!this.isMediaOpen && !this.hasEnded) this.fail();
    };
  }

  end(): void {
    if (this.hasEnded) return;
    this.hasEnded = true;
    this.tellHungUp();
  }

  private read({ event, media }: MediaMessage): void {
    if (event === "start") {
      this.isPickedUp = true;
      this.tellPickedUp();
    } else if (event === "media" && media) {
      this.tellAudio(Buffer.from(media.payload, "base64"));
    } else if (event === "stop") {
      this.media?.close();
    }
  }

  private send(message: object): void {
    if (this.media?.readyState === WebSocket.OPEN) this.media.send(JSON.stringify(message));
  }
}
