/** 듣고 있다는 뜻으로만 내는 소리와 인사예요. */
const NOD = /^(?:[음흠아오어]+|오케이|여보세요|u+h+|u*h*m+|a+h+|o+h+|h+m+|ok|okay|hi|hello)$/iu;
/** 물어본 말에 하면 맞다는 대답이고, 아니면 맞장구예요. */
const YES_OR_NOD = /^(?:네+|넵|예|응|mm-?hmm?|uh-?huh)$/iu;

/** 맞장구를 뺀 나머지예요. */
export function withoutNods(text: string): string {
  return text.replace(/[\p{L}'’-]+/gu, (word) =>
    NOD.test(word) || YES_OR_NOD.test(word) ? "" : word,
  );
}

/** 상대가 한 말에 맞장구만 치지 않고, 무엇이든 대답하거나 말했는지예요. */
export function saysSomething(reply: string, to: string): boolean {
  if (/[\p{L}\p{N}]/u.test(withoutNods(reply))) return true;
  const words = reply.match(/[\p{L}'’-]+/gu) ?? [];
  return to.includes("?") && words.some((word) => YES_OR_NOD.test(word));
}
