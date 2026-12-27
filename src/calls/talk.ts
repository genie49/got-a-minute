import { converse, type Ending, type Moment } from "../conversation/conversation.ts";
import type { Brain, Ears, Line, Message, Voice } from "../conversation/parts.ts";
import { paced } from "../conversation/stretch.ts";
import type { Said } from "../conversation/turn.ts";
import { paceAfter } from "./pace.ts";
import type { CallLine } from "./phone.ts";
import { type Cues, prompted } from "./prompter.ts";

/** 통화 한 번에 쓰는 귀, 머리, 목소리예요. 통화가 끝나면 닫아요. */
export interface Senses {
  ears: Ears;
  brain: Brain;
  voice: Voice;
  close(): void;
}

export interface TalkOptions {
  /** 친구 이름 */
  friend: string;
  briefing: string;
  caller: "friend" | "user";
  /** 둘 다 아는 다른 사용자들 */
  others: Cues["others"];
  /** 이번 통화에 섞고 싶은 표현 */
  phrases: Cues["phrases"];
  /** 친구가 한 번에 이만큼 말했으면 상대에게 자리를 내줘요. */
  enoughWords: number;
  /** 친구가 말하는 빠르기. 100이 원래 빠르기예요. */
  talkSpeed: number;
  /** 이만큼 이야기하면 친구가 가 봐야 한다고 해요. */
  minutes: number;
  onPickUp: () => void;
  /** 통화를 그만두게 할 때 써요. 까닭으로는 StopReason을 줘요. */
  signal: AbortSignal;
  now?: () => number;
}

export type StopReason = "host hung up" | "server stopped" | "no answer";

export interface Talked {
  said: Said[];
  because: Ending | StopReason | "could not connect" | "voicemail" | "out of time";
  /** 사용자가 말을 마치고 친구가 말을 시작할 때까지 걸린 시간들 */
  gapsMs: number[];
  /** 통화하면서 부탁받은 대로 바꾼 빠르기 */
  talkSpeed: number;
}

const WHEN_LOST = "Sorry, you cut out for a second there. What was that?";
/**
 * 사업자는 30초쯤 울리다 끊어 줘요. 그 소식을 놓치면 두 사람이 계속 통화 중인 것으로 남아서, 이만큼 지나도
 * 받지 않으면 우리가 끊어요.
 */
const RING_MS = 60_000;
/** 인사할 시간까지 줬는데도 안 끊으면 그냥 끊어요. */
const GRACE_MINUTES = 1;
/** 받자마자 이런 말이 들리면 사람이 받은 게 아니에요. */
const VOICEMAIL = /소리샘|음성\s*사서함|연결이 되지 않아|삐\s*소리/;
const VOICEMAIL_WITHIN_MS = 20_000;
const MINUTE = 60_000;
/** 전화를 받을 때까지 첫소리가 안 났어도 이만큼은 더 기다려 봐요. 곧 나오면 첫마디가 그만큼 빨라져요. */
const FIRST_SOUND_MS = 30_000;

/** 전화가 울리는 순간부터 끊을 때까지예요. 대화에 시간 제한과 음성사서함 확인, 친구에게 건네는 귀띔을 더해요. */
export async function talk(line: CallLine, senses: Senses, options: TalkOptions): Promise<Talked> {
  const { caller, enoughWords, minutes, signal, now = () => performance.now() } = options;
  const gapsMs: number[] = [];
  let { talkSpeed } = options;
  let pickedUpAt: number | undefined;
  /** 먼저 일어난 일이 통화가 끝난 까닭이에요. */
  let because: Talked["because"] | undefined;
  const stop = (reason: Talked["because"]) => {
    because ??= reason;
    line.hangUp();
  };
  let limit = setTimeout(stop, RING_MS, "no answer");
  signal.addEventListener("abort", () => stop(signal.reason), { once: true });
  // 사업자에게 걸어 달라고 하고 답을 기다리는 사이에 이미 취소했을 수도 있어요.
  if (signal.aborted) stop(signal.reason);

  const onMoment = (moment: Moment) => {
    if (moment.type === "started") gapsMs.push(moment.quietMs);
    if (moment.type === "lost") console.error("통화 중에 문제가 생겼어요:", moment.error);
    if (moment.type === "ended") because ??= moment.because;
  };
  const said = await converse(
    {
      line: noticingPickUp(line, () => {
        pickedUpAt = now();
        clearTimeout(limit);
        limit = setTimeout(stop, (minutes + GRACE_MINUTES) * MINUTE, "out of time");
        options.onPickUp();
      }),
      ears: noticingVoicemail(senses.ears, () => {
        const isFirst = pickedUpAt !== undefined && now() - pickedUpAt < VOICEMAIL_WITHIN_MS;
        if (caller === "friend" && isFirst) stop("voicemail");
      }),
      brain: noticingPace(
        prompted(senses.brain, {
          friend: options.friend,
          others: options.others,
          phrases: options.phrases,
          enoughWords,
          minutesLeft: () =>
            pickedUpAt === undefined ? minutes : minutes - (now() - pickedUpAt) / MINUTE,
        }),
        (messages) => {
          talkSpeed = paceAfter(options.talkSpeed, messages);
        },
      ),
      voice: paced(senses.voice, () => talkSpeed),
    },
    { friend: options.briefing, caller, whenLost: WHEN_LOST, onMoment, now },
  );
  clearTimeout(limit);
  if (pickedUpAt === undefined && because === "user hung up") {
    because = line.hasFailed ? "could not connect" : "no answer";
  }
  return { said, because: because ?? "lost", gapsMs, talkSpeed };
}

/**
 * 오래 쓰지 않은 목소리는 첫소리까지 15초 가까이 걸려요. 전화가 울리기 전에 한마디 시켜 두면 받자마자 말할 수
 * 있고, 목소리에 문제가 있는데 전화부터 거는 일도 없어요. 시간 안에 첫소리가 나지 않으면 false예요.
 */
export async function warmUp(
  voice: Voice,
  withinMs: number,
  signal: AbortSignal,
): Promise<boolean> {
  signal.throwIfAborted();
  const { promise, resolve, reject } = Promise.withResolvers<boolean>();
  const late = setTimeout(resolve, withinMs, false);
  signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  firstSound(voice, AbortSignal.any([signal, AbortSignal.timeout(FIRST_SOUND_MS)])).then(
    () => resolve(true),
    reject,
  );
  return promise.finally(() => clearTimeout(late));
}

async function firstSound(voice: Voice, signal: AbortSignal): Promise<void> {
  const text = (async function* () {
    yield "Hi.";
  })();
  for await (const { audio } of voice.speak(text, signal)) {
    if (audio.length > 0) return;
  }
  throw new Error("친구의 목소리가 나오지 않아요.");
}

function noticingPickUp(line: Line, onPickUp: () => void): Line {
  return {
    onPickUp: (listener) =>
      line.onPickUp(() => {
        onPickUp();
        listener();
      }),
    onAudio: (listener) => line.onAudio(listener),
    onHangUp: (listener) => line.onHangUp(listener),
    play: (audio) => line.play(audio),
    clear: () => line.clear(),
    hangUp: () => line.hangUp(),
  };
}

function noticingPace(brain: Brain, onAnswer: (messages: Message[]) => void): Brain {
  return {
    answer(messages, signal) {
      onAnswer(messages);
      return brain.answer(messages, signal);
    },
  };
}

function noticingVoicemail(ears: Ears, onVoicemail: () => void): Ears {
  return {
    listen: (onHeard, onLost) =>
      ears.listen((heard) => {
        if (VOICEMAIL.test(heard.text)) onVoicemail();
        onHeard(heard);
      }, onLost),
  };
}
