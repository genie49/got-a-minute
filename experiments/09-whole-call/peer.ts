import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

const TEXT = 0x1;
const CLOSE = 0x8;

/** WebSocket 연결의 서버 쪽 끝이에요. Node에는 거는 쪽만 있어서, 여기서 쓰는 만큼만 만들었어요. */
export class Peer {
  onMessage: (message: object) => void = () => {};
  isClosed = false;
  readonly closed: Promise<unknown>;
  private readonly socket: Duplex;
  private unread: Buffer = Buffer.alloc(0);

  constructor({ headers }: IncomingMessage, socket: Duplex) {
    this.socket = socket;
    this.closed = new Promise((resolve) => socket.once("close", resolve));
    void this.closed.then(() => {
      this.isClosed = true;
    });
    socket.on("error", () => {});
    socket.on("data", (data: Buffer) => this.read(data));
    const key = `${headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`;
    const welcome = [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${createHash("sha1").update(key).digest("base64")}`,
    ];
    socket.write(`${welcome.join("\r\n")}\r\n\r\n`);
  }

  send(message: object): void {
    this.write(TEXT, Buffer.from(JSON.stringify(message)));
  }

  close(code = 1000): void {
    const body = Buffer.alloc(2);
    body.writeUInt16BE(code);
    this.write(CLOSE, body);
    this.isClosed = true;
    this.socket.end();
  }

  /** 끊는다는 말도 없이 끊겨요. */
  drop(): void {
    this.isClosed = true;
    this.socket.destroy();
  }

  private write(opcode: number, body: Buffer): void {
    if (this.isClosed) return;
    const isShort = body.length < 126;
    const head = Buffer.alloc(isShort ? 2 : 4);
    head[0] = 0x80 | opcode;
    head[1] = isShort ? body.length : 126;
    if (!isShort) head.writeUInt16BE(body.length, 2);
    this.socket.write(Buffer.concat([head, body]));
  }

  private read(data: Buffer): void {
    this.unread = Buffer.concat([this.unread, data]);
    for (let frame = this.nextFrame(); frame; frame = this.nextFrame()) {
      if (frame.opcode === TEXT) this.onMessage(JSON.parse(frame.body.toString()));
      if (frame.opcode === CLOSE) this.close();
    }
  }

  private nextFrame(): { opcode: number; body: Buffer } | undefined {
    const { unread } = this;
    const [first = 0, second = 0] = unread;
    const short = second & 0x7f;
    const at = short === 127 ? 10 : short === 126 ? 4 : 2;
    if (unread.length < at) return undefined;
    let length = short;
    if (short === 126) length = unread.readUInt16BE(2);
    if (short === 127) length = Number(unread.readBigUInt64BE(2));
    const end = at + 4 + length;
    if (unread.length < end) return undefined;
    const mask = unread.subarray(at, at + 4);
    const body = unread.subarray(at + 4, end).map((byte, i) => byte ^ (mask[i % 4] ?? 0));
    this.unread = unread.subarray(end);
    return { opcode: first & 0x0f, body: Buffer.from(body) };
  }
}
