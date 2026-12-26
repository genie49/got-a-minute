/** 한 사람이 영어로 한 말을 세어 본 값이에요. 통화 길이가 달라도 견줄 수 있게 비율과 평균만 써요. */
export interface Speech {
  /** 영어 낱말 수예요. 적으면 다른 값도 믿기 어려워요. */
  words: number;
  /** 한 번 말할 때의 낱말 수예요. 길어질수록 차이를 덜 치려고 로그로 세요. */
  turn: number;
  /** 낱말 50개마다 서로 다른 낱말의 비율 */
  variety: number;
  /** because, when처럼 말을 잇는 낱말이 100개에 몇 번 나오는지 */
  joining: number;
  /** 지난 일을 말하는 꼴이 100개에 몇 번 나오는지 */
  past: number;
  /** would, could처럼 짐작하거나 부드럽게 하는 낱말이 100개에 몇 번 나오는지 */
  softening: number;
}

const FILLER = /^(?:u+h*r*|u*h+m*|u+h*m+|e+r+m*|a+h+|m+|h+m+|e+h+|mm-?hmm|uh-?huh)$/;
const JOINING = new Set(
  `because when if while although though since that which who where after before until unless
   whether as so but then however also actually instead`.split(/\s+/),
);
const PAST = new Set(
  `was were went had did said got came took made saw thought knew told found gave felt left began
   kept brought bought met ran sat stood lost paid sent spent spoke taught wrote ate drank drove
   fell forgot heard held slept wore won broke chose grew rode sang swam woke`.split(/\s+/),
);
const SOFTENING = new Set(["would", "could", "might", "should", "may", "must"]);
const WINDOW = 50;
const WINDOW_STEP = 10;

/**
 * 말한 차례마다 받아 적은 글을 넣으면 세어 줘요. 받아쓰기는 "음"이나 더듬은 말을 남기기도 하고 빼기도
 * 해서, 어느 쪽이든 비슷한 값이 나오게 그런 말을 먼저 걸러요. 영어를 하지 않았으면 undefined예요.
 */
export function measure(turns: string[]): Speech | undefined {
  const said = turns.map(wordsOf).filter((words) => words.length > 0);
  const words = said.flat();
  if (words.length === 0) return undefined;
  const per100 = (counts: (word: string) => boolean) =>
    (100 * words.filter(counts).length) / words.length;
  return {
    words: words.length,
    turn: Math.log(words.length / said.length),
    variety: varietyOf(words),
    joining: per100((word) => JOINING.has(word)),
    past: per100((word) => PAST.has(word) || (word.length > 4 && word.endsWith("ed"))),
    softening: per100((word) => SOFTENING.has(word)),
  };
}

function wordsOf(turn: string): string[] {
  const words =
    turn
      .replaceAll("’", "'")
      .toLowerCase()
      .match(/[a-z][a-z'-]*/g) ?? [];
  // 끊긴 말은 "ho-"처럼 붙임표로 끝나요.
  return withoutRepeats(words.filter((word) => !FILLER.test(word) && !word.endsWith("-")));
}

/** "I went I went to"처럼 바로 되풀이한 말은 한 번만 세요. */
function withoutRepeats(words: string[]): string[] {
  const kept: string[] = [];
  for (const word of words) {
    kept.push(word);
    for (let size = 1; size <= 3; size += 1) {
      const last = kept.slice(-size);
      const before = kept.slice(-2 * size, -size);
      if (before.length === size && last.every((one, index) => one === before[index])) {
        kept.splice(-size);
        break;
      }
    }
  }
  return kept;
}

function varietyOf(words: string[]): number {
  const shares: number[] = [];
  for (let start = 0; start === 0 || start + WINDOW <= words.length; start += WINDOW_STEP) {
    const window = words.slice(start, start + WINDOW);
    shares.push(new Set(window).size / window.length);
  }
  return shares.reduce((sum, share) => sum + share, 0) / shares.length;
}
