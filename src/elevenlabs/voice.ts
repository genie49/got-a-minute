import { BYTES_PER_MS, type Spoken, type SpokenWord, type Voice } from "../conversation/parts.ts";

const URL = `wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input?${new URLSearchParams({
  model_id: "eleven_v4_turbo",
  output_format: "ulaw_8000",
  sync_alignment: "true",
})}`;

/** 연결에 0.2~0.3초가 걸려서 미리 열어 둬요. 답을 버리고 바로 다시 만들 때도 있어서 둘이에요. */
const SPARES = 2;
/** 20초 동안 아무것도 안 보내면 끊겨요. */
const KEEP_ALIVE_MS = 10_000;
/** 이만큼 소리가 안 오면 막힌 거예요. 오래 쓰지 않은 목소리는 첫소리까지 15초 가까이 걸린 적이 있어요. */
const SOUND_WITHIN_MS = 20_000;

interface Alignment {
  chars: string[];
  char_start_times_ms: number[];
  char_durations_ms: number[];
}

interface Message {
  audio?: string;
  alignment?: Alignment | null;
  is_final?: boolean;
  error?: string;
  message?: string;
}

/** 친구 한 명의 목소리예요. 통화를 시작하기 전에 만들고, 끝나면 닫아요. */
export function createVoice(options: { apiKey: string; voiceId: string }): LiveVoice {
  return new LiveVoice(options.apiKey, options.voiceId);
}

export class LiveVoice implements Voice {
  private readonly apiKey: string;
  private readonly voiceId: string;
  private readonly keepAlive: NodeJS.Timeout;
  private readonly spares: Promise<WebSocket>[] = [];

  constructor(apiKey: string, voiceId: string) {
    this.apiKey = apiKey;
    this.voiceId = voiceId;
    while (this.spares.length < SPARES) this.spares.push(this.open());
    this.keepAlive = setInterval(() => {
      for (const spare of this.spares) void this.refresh(spare);
    }, KEEP_ALIVE_MS);
  }

  /** 연결 하나로 답 하나를 읽어요. 읽던 것만 멈추는 방법이 없어서, 그만둘 때는 연결을 닫아요. */
  async *speak(sentences: AsyncIterable<string>, signal: AbortSignal): AsyncIterable<Spoken> {
    const rest = sentences[Symbol.asyncIterator]();
    const first = await rest.next();
    if (first.done || signal.aborted) return;
    const socket = await this.take();
    const abandon = () => socket.close();
    signal.addEventListener("abort", abandon);
    const spoken = listenTo(socket);
    void this.read(socket, first.value, rest).catch(abandon);
    try {
      yield* spoken;
    } finally {
      signal.removeEventListener("abort", abandon);
      socket.close();
    }
  }

  close(): void {
    clearInterval(this.keepAlive);
    for (const spare of this.spares) spare.then((socket) => socket.close()).catch(() => {});
  }

  private async read(socket: WebSocket, first: string, rest: AsyncIterator<string>): Promise<void> {
    const say = (text: string) => ({ inputs: [{ text, voice_id: this.voiceId, new_turn: false }] });
    // 짧은 글은 더 올 때까지 기다리게 되어 있어서, 첫 문장은 바로 읽으라고 해요.
    send(socket, { ...say(first), flush: true });
    for (let next = await rest.next(); !next.done; next = await rest.next()) {
      send(socket, say(next.value));
    }
    send(socket, { close_socket: true });
  }

  private async take(): Promise<WebSocket> {
    const spare = this.spares.shift();
    this.spares.push(this.open());
    return (spare && (await stillOpen(spare))) ?? this.open();
  }

  /** 미리 열어 둔 연결을 살려 두고, 그새 끊겼으면 새로 열어요. */
  private async refresh(spare: Promise<WebSocket>): Promise<void> {
    const socket = await stillOpen(spare);
    if (socket) send(socket, { keep_alive: true });
    else if (this.spares.includes(spare)) this.spares[this.spares.indexOf(spare)] = this.open();
  }

  private open(): Promise<WebSocket> {
    const socket = new WebSocket(URL, { headers: { "xi-api-key": this.apiKey } });
    const opened = new Promise<WebSocket>((resolve, reject) => {
      socket.onopen = () => {
        send(socket, { voices: [this.voiceId] });
        resolve(socket);
      };
      socket.onerror = () => reject(new Error("ElevenLabs 목소리: 연결하지 못했어요."));
    });
    opened.catch(() => {});
    return opened;
  }
}

async function stillOpen(opening: Promise<WebSocket>): Promise<WebSocket | null> {
  const socket = await opening.catch(() => null);
  return socket?.readyState === WebSocket.OPEN ? socket : null;
}

function send(socket: WebSocket, message: object): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function listenTo(socket: WebSocket): ReadableStream<Spoken> {
  const words = new WordTimes();
  let sentMs = 0;
  let silent: NodeJS.Timeout | undefined;
  const stop = () => {
    clearTimeout(silent);
    socket.onmessage = null;
    socket.onclose = null;
  };
  return new ReadableStream({
    start(controller) {
      const fail = (reason: string) => {
        stop();
        controller.error(new Error(`ElevenLabs 목소리: ${reason}`));
      };
      const waitForSound = () => {
        clearTimeout(silent);
        silent = setTimeout(() => fail("소리가 오지 않아요."), SOUND_WITHIN_MS);
      };
      waitForSound();
      socket.onclose = () => fail("중간에 끊겼어요.");
      socket.onmessage = ({ data }) => {
        waitForSound();
        const message: Message = JSON.parse(String(data));
        if (message.error) {
          fail(message.message ?? message.error);
          return;
        }
        const audio = Buffer.from(message.audio ?? "", "base64");
        const spoken = message.alignment ? words.read(message.alignment, sentMs) : [];
        if (message.is_final) spoken.push(...words.end());
        controller.enqueue({ audio, words: spoken });
        sentMs += audio.length / BYTES_PER_MS;
        if (!message.is_final) return;
        stop();
        controller.close();
      };
    },
    cancel: stop,
  });
}

/** 글자마다 오는 시간을 낱말로 모아요. 낱말이 두 조각에 걸쳐 오기도 해요. */
class WordTimes {
  private text = "";
  private endsAtMs = 0;

  read({ chars, char_start_times_ms, char_durations_ms }: Alignment, fromMs: number): SpokenWord[] {
    return chars.flatMap((char, i) => {
      if (!char.trim()) return this.end();
      this.text += char;
      this.endsAtMs = fromMs + (char_start_times_ms[i] ?? 0) + (char_durations_ms[i] ?? 0);
      return [];
    });
  }

  end(): SpokenWord[] {
    const { text, endsAtMs } = this;
    this.text = "";
    return text ? [{ text, endsAtMs }] : [];
  }
}
