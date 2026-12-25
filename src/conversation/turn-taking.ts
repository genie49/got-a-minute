/**
 * 듣고 있다는 표시라서, 이 말만 겹쳤을 때는 하던 말을 멈추지 않아요.
 * "uh h"처럼 받아쓰다 만 것도 넣어 둬요. 곧 "uh-huh"로 바뀌어요.
 */
const ACKNOWLEDGEMENTS = `
  yeah|yep|yup|yes|ok|okay|right|sure|true|totally|exactly|really|nice|cool|great|wow
  oh|ooh|ah|aha|haha|hahaha|uh|huh|uh h|uh huh|um|mm|mm h|mm hm|mm hmm|mhm|mmhm|hm|hmm
  i see|got it|no way|for real
  네|넵|네네|예|응|응응|어|어어|음|아|오|와|우와|헐|대박|진짜|정말|그래|그렇구나|그치|맞아|아하|하하`
  .trim()
  .replace(/\n\s*/g, "|");
const ONLY_ACKNOWLEDGEMENTS = new RegExp(`^(?:(?:${ACKNOWLEDGEMENTS})(?: |$))*$`, "u");

export function wordsIn(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
}

export function isAcknowledgement(text: string): boolean {
  return ONLY_ACKNOWLEDGEMENTS.test(wordsIn(text).join(" "));
}

/**
 * 같은 말로 볼 만큼만 바뀌었는지예요. 확정되면서 문장부호가 바뀌거나 "apple"이 "apples"가 될 때가
 * 많은데, 그래도 대답은 달라지지 않아요.
 */
export function sameWords(one: string, other: string): boolean {
  const plain = (text: string) => wordsIn(text).map((word) => word.replace(/s$/, ""));
  return plain(one).join(" ") === plain(other).join(" ");
}

/** 이미 한 말에 있던 낱말뿐인지예요. */
export function onlyRepeats(text: string, said: string): boolean {
  const already = new Set(wordsIn(said));
  return wordsIn(text).every((word) => already.has(word));
}
