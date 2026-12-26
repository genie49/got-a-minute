// 서버보다 먼저 불러서, 서버가 부르는 바깥 주소를 흉내 낸 세상으로 돌려요. 그 밖의 곳으로는 나가지 못해요.
import http2 from "node:http2";
import { syncBuiltinESMExports } from "node:module";

const { WORLD_PORT, WORLD_HTTP2_PORT } = process.env;
const OUTSIDE = /^(?:https|wss):\/\/(?:api\.koreaaitel\.com|api\.elevenlabs\.io|openrouter\.ai)/;

function inWorld(address: unknown): string {
  const text = String(address);
  if (!OUTSIDE.test(text)) throw new Error(`흉내 내지 않은 곳으로 나가려 했어요: ${text}`);
  const scheme = text.startsWith("wss") ? "ws" : "http";
  return text.replace(OUTSIDE, `${scheme}://127.0.0.1:${WORLD_PORT}`);
}

const { fetch, WebSocket } = globalThis;
const { connect } = http2;
globalThis.fetch = async (address, options) => fetch(inWorld(address), options);
globalThis.WebSocket = class extends WebSocket {
  constructor(address: string | URL, options?: ConstructorParameters<typeof WebSocket>[1]) {
    // 소리 연결의 주소는 흉내 낸 사업자가 알려 줘서 벌써 안쪽이에요.
    super(String(address).startsWith("ws://127.0.0.1:") ? address : inWorld(address), options);
  }
};
http2.connect = ((address: string) => {
  inWorld(address);
  return connect(`http://127.0.0.1:${WORLD_HTTP2_PORT}`);
}) as typeof connect;
syncBuiltinESMExports();
