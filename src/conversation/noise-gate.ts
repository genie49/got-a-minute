import { loudnessOf } from "./loudness.ts";
import { BYTES_PER_MS, type PhoneAudio } from "./parts.ts";

/**
 * 이보다 작은 소리는 전화기에 대고 한 말이 아니에요. 휴대전화는 스피커폰에서도 상대 목소리를 100분의 1
 * 아래로 줄여서 돌려보내요(3GPP TS 26.131). 그렇게 돌아온 친구의 목소리는 커도 45쯤이에요.
 */
const TOO_FAINT = 100;
/** 말의 첫소리와 끝소리는 작아서, 말소리 앞뒤로 이만큼은 작은 소리도 그대로 들려줘요. */
const BEFORE_MS = 200;
const AFTER_MS = 600;

/**
 * 받아쓰기는 200분의 1로 작아진 목소리도 글로 적어요. 스피커폰에서 되돌아온 친구의 말이 사용자가 한 말로
 * 적히지 않게, 사용자가 말하지 않을 때는 조용한 소리를 대신 들려줘요.
 */
export class NoiseGate {
  private openForMs = 0;
  /** 곧 말을 시작할 수도 있어서 아직 넘기지 않은 작은 소리 */
  private held: PhoneAudio[] = [];

  /** 소리를 받아서, 지금 받아쓰기에 들려줄 소리를 돌려줘요. */
  pass(audio: PhoneAudio): PhoneAudio[] {
    const ms = audio.length / BYTES_PER_MS;
    this.openForMs = loudnessOf(audio) < TOO_FAINT ? this.openForMs - ms : AFTER_MS;
    this.held.push(audio);
    if (this.openForMs > 0) return this.held.splice(0);
    const heldMs = this.held.reduce((sum, { length }) => sum + length / BYTES_PER_MS, 0);
    const passed = heldMs > BEFORE_MS ? this.held.splice(0, 1) : [];
    return passed.map(({ length }) => new Uint8Array(length).fill(0xff));
  }
}
