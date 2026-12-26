import { Refusal } from "../refusal.ts";

/**
 * 사람이 적는 대로 받은 번호를 +8210… 모양으로 맞춰요. 전화가 왔을 때 누구인지 찾으려면
 * 저장한 모양이 하나여야 해요. 0 하나로 시작하면 한국 번호로 봐요.
 */
export function phoneNumber(written: string): string {
  const digits = written.replace(/[\s().-]/g, "").replace(/^(?:00)?82/, "+82");
  // +82 뒤에는 0을 빼야 하는데 함께 적는 사람이 많아요.
  const number = digits.replace(/^(?:\+820|0(?!0))/, "+82");
  if (!/^\+[1-9]\d{7,14}$/.test(number)) {
    throw new Refusal(
      `전화번호로 읽을 수 없어요: ${written}`,
      "010-1234-5678처럼 적어 주세요. 다른 나라 번호는 +로 시작해요.",
    );
  }
  return number;
}

/** 전화 사업자는 한국 번호를 010…처럼 받아요. */
export function domestic(number: string): string {
  return number.replace(/^\+82/, "0");
}
