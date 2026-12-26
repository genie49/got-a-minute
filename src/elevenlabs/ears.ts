import {
  BYTES_PER_MS,
  type Ears,
  type Heard,
  type Listening,
  type PhoneAudio,
} from "../conversation/parts.ts";

const URL = `wss://api.elevenlabs.io/v1/speech-to-text/realtime?${new URLSearchParams({
  model_id: "scribe_v3_live",
  audio_format: "ulaw_8000",
  multilang_mode: "true",
  language_code: "en",
  secondary_languages: "ko",
})}`;

/** 전화 소리는 20ms씩 와요. 0.1초씩 묶어 보내는 것보다 두 개씩 보내면 글이 조금 더 빨리 와요. */
const CHUNK_BYTES = 40 * BYTES_PER_MS;
const silence = (ms: number) => new Uint8Array(ms * BYTES_PER_MS).fill(0xff);
/** 처음 2초를 받은 뒤부터 글로 옮겨서, 연결하자마자 조용한 소리로 채워 둬요. */
const WARM_UP = silence(2400);
/** 15초 동안 아무것도 안 보내면 끊겨요. 신호가 가는 동안에는 보낼 소리가 없어요. */
const KEEP_ALIVE_MS = 5000;
const RECONNECT_MS = 200;
const MOST_RECONNECTS = 5;
/**
 * 말을 하다 멈췄으면 끝에 마침표를 찍지 않거나 "-"나 "..."를 붙여 줘요. 억양이 강하면
 * 따로 알려 주는 turn_probability보다 이쪽이 잘 맞아요.
 */
const ENDS_SENTENCE = /(?<!\.\.)[.?!]["'”’)]*$/;

interface Message {
  message_type: string;
  text?: string;
  error?: string;
}

/** 통화 소리를 들리는 대로 글로 옮겨요. 영어에 섞인 한국어도 알아들어요. */
export function createEars(options: { apiKey: string }): Ears {
  return { listen: (onHeard, onLost) => new Transcript(options.apiKey, onHeard, onLost) };
}

class Transcript implements Listening {
  private readonly apiKey: string;
  private readonly onHeard: (heard: Heard) => void;
  private readonly onLost: (error: Error) => void;
  private readonly keepAlive: NodeJS.Timeout;
  private socket: WebSocket;
  private isOpen = false;
  private isClosed = false;
  private reconnects = 0;
  /** 아직 보내지 않은 소리 */
  private waiting: Uint8Array = new Uint8Array();
  /** 지난번에 살핀 뒤로 무엇이든 보냈는지 */
  private hasSent = false;

  constructor(apiKey: string, onHeard: (heard: Heard) => void, onLost: (error: Error) => void) {
    this.apiKey = apiKey;
    this.onHeard = onHeard;
    this.onLost = onLost;
    this.socket = this.connect();
    this.keepAlive = setInterval(() => {
      if (!this.hasSent) this.send(silence(100));
      this.hasSent = false;
    }, KEEP_ALIVE_MS);
  }

  hear(audio: PhoneAudio): void {
    this.waiting = Buffer.concat([this.waiting, audio]);
    if (this.isOpen && this.waiting.length >= CHUNK_BYTES) this.sendWaiting();
  }

  settle(): void {
    // 끊긴 동안 쌓인 소리는 이어지자마자 확정하면 짧은 말이 사라져서, 글이 먼저 오게 둬요.
    if (this.isOpen) this.sendWaiting(true);
  }

  close(): void {
    this.isClosed = true;
    clearInterval(this.keepAlive);
    this.socket.close();
  }

  private connect(): WebSocket {
    const socket = new WebSocket(URL, { headers: { "xi-api-key": this.apiKey } });
    let reason = "연결이 끊겼어요.";
    socket.onmessage = ({ data }) => {
      const message: Message = JSON.parse(String(data));
      if (message.error) reason = message.error;
      else this.read(message);
    };
    let isLost = false;
    const onLost = () => {
      if (isLost) return;
      isLost = true;
      this.isOpen = false;
      if (this.isClosed) return;
      // 받아쓰던 말은 여기까지예요. 다시 연결하면 새 구간부터 받아써요.
      this.tell("", true);
      this.reconnects += 1;
      if (this.reconnects > MOST_RECONNECTS) {
        this.close();
        this.onLost(new Error(`ElevenLabs가 더는 받아쓰지 못해요. ${reason}`));
        return;
      }
      // 끊긴 동안 들은 소리는 waiting에 쌓였다가 다시 연결되면 나가요.
      setTimeout(() => {
        if (!this.isClosed) this.socket = this.connect();
      }, RECONNECT_MS);
    };
    socket.onclose = onLost;
    // Node는 한 번도 열리지 못한 연결에 close 없이 error만 알려요.
    socket.onerror = onLost;
    return socket;
  }

  private read({ message_type: type, text = "" }: Message): void {
    if (type === "session_started") {
      this.isOpen = true;
      this.send(WARM_UP);
      if (this.waiting.length) this.sendWaiting();
    } else if (type === "partial_transcript") {
      this.reconnects = 0;
      this.tell(text, false);
    } else if (type === "committed_transcript") {
      this.tell(text, true);
    }
  }

  private tell(text: string, settled: boolean): void {
    this.onHeard({ text, finished: ENDS_SENTENCE.test(text), settled });
  }

  private sendWaiting(commit = false): void {
    this.send(this.waiting, commit);
    this.waiting = new Uint8Array();
  }

  private send(audio: Uint8Array, commit = false): void {
    if (!this.isOpen) return;
    this.hasSent = true;
    this.socket.send(
      JSON.stringify({
        message_type: "input_audio_chunk",
        audio_base_64: Buffer.from(audio).toString("base64"),
        commit,
        sample_rate: 8000,
      }),
    );
  }
}
