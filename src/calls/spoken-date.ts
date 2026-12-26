import { daysBetween, localDate } from "../group/local-time.ts";

/** 모델은 날짜 계산을 자주 틀려서, 친구에게는 "on Monday, in 3 days"처럼 풀어서 알려 줘요. */
export function spokenDate(date: string, today: string): string {
  const days = daysBetween(today, date);
  const weekday = new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  if (Math.abs(days) < 7) return `on ${weekday}, ${apart(`${Math.abs(days)} days`, days)}`;
  if (Math.abs(days) < 14) return `on ${calendar(date)}, ${apart(`${Math.abs(days)} days`, days)}`;
  if (Math.abs(days) < 60) {
    return `on ${calendar(date)}, ${apart(`about ${Math.round(Math.abs(days) / 7)} weeks`, days)}`;
  }
  return `on ${calendar(date)}, ${apart(`about ${Math.round(Math.abs(days) / 30)} months`, days)}`;
}

function apart(length: string, days: number): string {
  return days > 0 ? `in ${length}` : `${length} ago`;
}

function calendar(date: string): string {
  return new Date(date).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** 이미 지난 때예요. 같은 날이면 얼마나 됐는지까지 알려 줘요. */
export function spokenAgo(at: Date, now: Date, timezone: string): string {
  const [day, today] = [localDate(at, timezone), localDate(now, timezone)];
  if (day !== today) return spokenDate(day, today);
  const minutes = Math.round((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "about an hour ago" : `about ${hours} hours ago`;
}

/** "Friday evening, 7:12 PM, December 25"처럼 지금이 언제인지 알려 줘요. */
export function spokenNow(now: Date, timezone: string): string {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: timezone, ...options }).format(now);
  const hour = Number(part({ hour: "numeric", hourCycle: "h23" }));
  const time = part({ hour: "numeric", minute: "2-digit" });
  return `${part({ weekday: "long" })} ${partOfDay(hour)}, ${time}, ${part({ month: "long", day: "numeric" })}`;
}

function partOfDay(hour: number): string {
  if (hour < 5) return "in the middle of the night";
  if (hour < 12) return "morning";
  if (hour < 18) return "afternoon";
  return hour < 22 ? "evening" : "night";
}
