import { z } from "zod";
import { Refusal } from "../refusal.ts";

const DAY = 86_400_000;

/** 그 시간대의 날짜예요. YYYY-MM-DD로 적어요. */
export function localDate(at: Date, timezone: string): string {
  return localTime(at, timezone).slice(0, 10);
}

/** 그 시간대의 날짜와 시각이에요. "2026-12-26 19:30"으로 적어요. */
export function localTime(at: Date, timezone: string): string {
  // 스웨덴에서 날짜를 적는 모양이 ISO와 같아요.
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(at);
}

/** "2026-12-26 19:30"처럼 그 시간대로 적은 때를 읽어요. 뒤에 +09:00을 붙였으면 그것을 따라요. */
export function fromLocalTime(written: string, timezone: string): Date {
  const text = written.trim().replace(" ", "T");
  const isAbsolute = /(?:Z|[+-]\d{2}:?\d{2})$/.test(text);
  const read = Date.parse(isAbsolute ? text : `${text}Z`);
  const [day = "", time] = text.split("T");
  if (Number.isNaN(read) || !time || !isDate(day)) {
    throw new Refusal(`때를 읽을 수 없어요: ${written}`, "2026-12-26T19:30처럼 적어 주세요.");
  }
  if (isAbsolute) return new Date(read);
  const offsetAt = (at: number) => Date.parse(`${localTime(new Date(at), timezone)}Z`) - at;
  // 서머타임이 있으면 그날 시차가 달라서, 한 번 짐작한 때의 시차로 다시 셈해요.
  const guess = read - offsetAt(read);
  return new Date(read - offsetAt(guess));
}

/** Date는 2월 30일을 3월 2일로 읽어요. */
export function isDate(text: string): boolean {
  return z.iso.date().safeParse(text).success;
}

export function daysAfter(date: string, days: number): string {
  return new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / DAY);
}
