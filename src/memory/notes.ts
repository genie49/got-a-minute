import { z } from "zod";
import type { Said } from "../conversation/turn.ts";
import { isDate } from "../group/local-time.ts";
import { saysSomething } from "../learning/nods.ts";
import { anyFormOf } from "../learning/word-forms.ts";
import type { Clerk } from "../review/clerk.ts";
import type { Memory } from "./memories.ts";

/** 친구가 이미 기억하는 일과, 누구에 대한 것인지예요. */
interface Known {
  memory: Memory;
  about: string;
}

export interface CallToRemember {
  /** 친구 이름 */
  friend: string;
  /** 친구가 어떤 사람인지. 여기 적힌 것은 기억으로 다시 적지 않아요. */
  card: string;
  /** 통화한 사람이 불리는 이름 */
  person: string;
  personId: string;
  /** 호스트가 알려 준, 통화한 사람에 대한 것 */
  profile: string;
  /** 그룹의 다른 사람들과, 통화한 사람과 어떤 사이인지 */
  others: { name: string; relationship: string; profile: string }[];
  /** 통화한 날. YYYY-MM-DD */
  date: string;
  said: Said[];
  /** 통화한 사람에게 말해도 되는 것만이에요. 다른 사람의 비밀을 보여 주면 이 통화에서 들은 일로 다시 적어요. */
  known: Known[];
  /** 친구가 아직 이 사람에게 하지 않은 자기 소식 */
  untold: { id: string; what: string }[];
}

interface Fresh {
  about: string;
  what: string;
  /** 그 일이 있거나 있을 날. YYYY-MM-DD */
  date: string | null;
  isLasting: boolean;
  isPrivate: boolean;
}

export interface Notes {
  fresh: Fresh[];
  /** 바뀌었거나 틀린 것으로 밝혀져서, 새로 적은 것이 대신하는 기억의 id */
  outdated: string[];
  /** 그날이 지났고 어떻게 됐는지도 들었지만, 따로 새로 적지는 않은 기억의 id */
  over: string[];
  /** 아무에게나 해도 되던 이야기지만, 이제 통화한 사람과만 나눠야 하는 기억의 id */
  hushed: string[];
  /** 이번에 말한 자기 소식의 id */
  told: string[];
}

/** 통화에서 다음 주에도 기억할 만한 일을 골라요. 이미 아는 일은 다시 적지 않고, 바뀐 일은 바로잡아요. */
export async function takeNotes(clerk: Clerk, call: CallToRemember): Promise<Notes> {
  const { known, untold } = call;
  const names = [call.friend, call.person, ...call.others.map(({ name }) => name)];
  const answer = await clerk.fill({
    instructions: instructionsFor(call),
    text: textOf(call),
    shape: shapeFor(call),
  });
  const settled = answer.outdated.flatMap((number) => known[number - 1] ?? []);
  const kept = known.filter((one) => !settled.includes(one));
  const written = writtenIn(answer, call);
  const fresh = freshIn(written, call).filter(
    ({ what }) => !kept.some(({ memory }) => memory.what === what),
  );

  const isPast = ({ memory: { happensOn } }: Known) => happensOn !== null && happensOn <= call.date;
  // 있을 거라던 날의 일을 새로 적었으면, 번호를 빠뜨렸어도 어떻게 됐는지 들은 거예요. 앞의 것을 함께 두면 친구가
  // 그것만 보고 어떻게 됐냐고 또 물어요.
  const retold = kept.filter(
    (one) => isPast(one) && fresh.some((note) => tellsHowItWent(note, one, names)),
  );
  const over = settled.filter(
    (one) => isPast(one) && !fresh.some(({ about }) => about === one.about),
  );
  // 이미 적어 둔 일을 비밀로 해 달라고 하면 새로 적지 않아서, 건너뛴 것까지 봐요.
  const nowPrivate = written.filter((one) => one.private).map(({ what }) => what);
  const tippingOff = await tipOffs(clerk, [...answer.secrets, ...nowPrivate], fresh, call);
  const hushed = new Set([...nowPrivate, ...tippingOff]);

  const idsOf = (some: Known[]) => some.map(({ memory }) => memory.id);
  return {
    fresh: fresh.map((one) => (hushed.has(one.what) ? { ...one, isPrivate: true } : one)),
    outdated: idsOf([...settled.filter((one) => !over.includes(one)), ...retold]),
    over: idsOf(over),
    hushed: idsOf(known.filter(({ memory }) => !memory.isPrivate && hushed.has(memory.what))),
    told: answer.told.flatMap((number) => untold[number - 1]?.id ?? []),
  };
}

function shapeFor({ person, others }: CallToRemember) {
  const names = [person, ...others.map(({ name }) => name)];
  const note = {
    // 친구가 넘겨짚은 말을 상대에게 들은 일로 적어서, 어느 말에서 알았는지부터 적게 해요. 자기 이야기에는 쓸 데가
    // 없지만, 두 목록의 칸이 다르면 모델이 헷갈려서 빈칸만 끝없이 써요.
    quote: z.string(),
    what: z.string(),
    day: z.string().nullable(),
    lasting: z.boolean(),
    private: z.boolean(),
    // 이미 아는 일은 적지 말라고 해도 적어서, 스스로 표시하게 하고 코드로 걸러요.
    skip: z.boolean(),
  };
  // 지시문에서 설명하는 칸과 순서가 같아야 해요. 설명하지 않은 칸이 남아 있으면 모델이 끝난 줄 알고 빈칸만
  // 끝없이 써요.
  return z.object({
    // 무엇이 비밀인지 먼저 적어 보게 해야, 비밀이라는 말 없이 한 뒷이야기까지 비밀로 알아봐요.
    secrets: z.array(z.string()),
    notes: z.array(z.object({ ...note, about: z.enum(names as [string, ...string[]]) })),
    // 자기가 한 말은 따로 물어야 빠뜨리지 않아요.
    mine: z.array(z.object(note)),
    outdated: z.array(z.number().int()),
    told: z.array(z.number().int()),
  });
}

/** 이보다 짧은 말은 다른 말 속에 우연히 들어 있곤 해요. */
const SHORT = 5;

type Written = Omit<z.infer<ReturnType<typeof shapeFor>>["notes"][number], "quote">;

function writtenIn(
  { notes, mine }: z.infer<ReturnType<typeof shapeFor>>,
  { friend, said }: CallToRemember,
): Written[] {
  const heard = notes.filter(({ quote }) => wasTold(said, quote));
  const all = [...heard, ...mine.map((one) => ({ ...one, about: friend }))];
  // 가끔 이름만 적고 말아요.
  return all.filter(({ what }) => what.trim().includes(" "));
}

/**
 * 모델은 친구가 넘겨짚은 말도 상대에게 들은 일로 적어요. 인용한 것이 친구의 말이면 상대가 그 말에 맞장구만 치지
 * 않고 대답했는지 봐요. 통화에서 찾지 못한 인용은 말을 다듬어 적은 것이라 믿어요.
 */
function wasTold(said: Said[], quote: string): boolean {
  const wanted = letters(quote);
  if (!wanted) return false;
  const lines = said.filter(({ who }) => who !== "note");
  // 두 사람의 말을 이어서 인용하기도 해요.
  const quoted = [...lines.keys()].filter((index) => {
    const line = letters(lines[index]?.text ?? "");
    return line.includes(wanted) || (line.length > SHORT && wanted.includes(line));
  });
  if (quoted.length === 0) return saysSomething(quote, "");
  return quoted.some((index) => {
    const line = lines[index];
    if (line?.who === "user") return saysSomething(line.text, lines[index - 1]?.text ?? "");
    const after = lines.slice(index + 1);
    const end = after.findIndex(({ who }) => who === "friend");
    const reply = after.slice(0, end < 0 ? undefined : end).map(({ text }) => text);
    return saysSomething(reply.join(" "), line?.text ?? "");
  });
}

function letters(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function freshIn(written: Written[], { friend }: CallToRemember): Fresh[] {
  const fresh = written
    .filter(({ skip }) => !skip)
    .map(({ about, what, day, lasting, private: isPrivate }) => ({
      // 자기 이야기를 상대의 일로도 한 번 더 적곤 해요.
      about: startsWithName(what, friend) ? friend : about,
      what,
      date: day && isDate(day) ? day : null,
      isLasting: lasting,
      isPrivate,
    }));
  return [...new Map(fresh.map((one) => [one.what, one])).values()];
}

/** Victor의 일과 Victoria의 일을 헷갈리지 않게 이름이 끝나는 곳까지 봐요. */
function startsWithName(what: string, name: string): boolean {
  return what.startsWith(name) && !/^[\p{L}-]/u.test(what.slice(name.length));
}

/** 날짜 칸을 비워 두고 글 안에만 "March 5"라고 적기도 해요. */
function tellsHowItWent(note: Fresh, { about, memory }: Known, names: string[]): boolean {
  const { what, happensOn, learnedOn } = memory;
  if (happensOn === null || learnedOn >= happensOn || note.about !== about) return false;
  const date = new Date(happensOn).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
  const day = date.replace(/^\w+, /, "");
  const isThatDay =
    note.date === happensOn || new RegExp(`${happensOn}|${day}(?!\\d)`).test(note.what);
  // 같은 날 있었던 다른 일을 듣고 내리면 안 돼요. 비밀을 그렇게 내리면 뒷이야기가 새요.
  return isThatDay && sharesWord(note.what, what, `${names.join(" ")} ${date}`);
}

/** 어떤 일을 적든 나오는 낱말이에요. 꼴이 바뀐 것도 함께 빼요. */
const EVERYDAY_WORDS = `
be have do go get give make take come say tell want need like plan start think ask use busy
my me myself she they the and for not but all any can may how out off who why one two new now own per too yet
about after again also another around because before could cannot during every first from into just last later
long many more most much never next old once only other over really same should since some someone something soon
still such than that then there these thing this those through time until very well what when where which while will
with without would
day week weekend month year morning afternoon evening night today tonight tomorrow yesterday
holiday christmas eve chuseok seollal
`;

/** 누가 언제 한 일인지 말고도 겹치는 낱말이 있는지 봐요. "is moving"과 "moved"는 겹쳐요. */
function sharesWord(one: string, other: string, besides: string): boolean {
  const wordsIn = (text: string) => text.match(/\p{L}+/gu) ?? [];
  const formsOf = (words: string[]) => new RegExp(`^(?:${words.map(anyFormOf).join("|")})$`, "iu");
  const everyday = formsOf(wordsIn(`${besides} ${EVERYDAY_WORDS}`));
  const bigWordsIn = (text: string) =>
    wordsIn(text).filter((word) => word.length > 2 && !everyday.test(word));
  const known = formsOf(bigWordsIn(other));
  return bigWordsIn(one).some((word) => known.test(word));
}

/**
 * 비밀의 뒷이야기는 비밀이라는 말 없이 해서, 적으면서 다 알아보지 못해요. 비밀과 나란히 놓고 한 번 더 물어요.
 * 새로운 비밀을 들었으면, 전에 들은 이야기 가운데 그 비밀을 짐작하게 하는 것도 찾아요.
 */
async function tipOffs(
  clerk: Clerk,
  newSecrets: string[],
  fresh: Fresh[],
  { person, personId, known }: CallToRemember,
): Promise<string[]> {
  const textsOf = (some: Known[]) => some.map(({ memory }) => memory.what);
  // 이번에 내린 기억도 견줘요. 옛 비밀을 빼면 그것을 대신한 뒷이야기가 새고, 그냥 하던 이야기를 빼면 똑같이
  // 기억하는 다른 친구가 말해요.
  const oldSecrets = known.filter(({ memory }) => memory.isPrivate);
  // 다른 사람이 말해 준 제 이야기는 이 사람의 비밀과 상관이 없어요. 호스트가 넣은 것은 누가 말해 줬는지 몰라요.
  const toldBefore = known.filter(
    ({ about, memory: { isPrivate, toldBy } }) =>
      !isPrivate && (about === person || toldBy === personId || toldBy === null),
  );
  const secrets = [...textsOf(oldSecrets), ...newSecrets];
  const open = [
    ...(newSecrets.length > 0 ? textsOf(toldBefore) : []),
    ...fresh.filter(({ isPrivate }) => !isPrivate).map(({ what }) => what),
  ];
  if (secrets.length === 0 || open.length === 0) return [];
  const { tips_off } = await clerk.fill({
    instructions: `${person} told you some secrets, and the notes below are what you might bring up with ${person}'s friends. Find the notes that could tip them off, even a little: anything that's part of a secret, follows from it, or would make them ask questions that lead there. Put the numbers of those notes in tips_off. Notes about something else stay out of it, and often none of them tip anybody off.`,
    text: `Secrets:\n${secrets.map((what) => `- ${what}`).join("\n")}\n\nNotes:\n${open.map((what, index) => `${index + 1}. ${what}`).join("\n")}`,
    shape: z.object({ tips_off: z.array(z.number().int()) }),
  });
  return tips_off.flatMap((number) => open[number - 1] ?? []);
}

function instructionsFor({ friend, person }: CallToRemember): string {
  return `You are ${friend}. You just got off the phone with ${person}. Write down what a good friend would still remember weeks from now, so the next call can pick up where this one left off.

secrets: what the others mustn't find out from you, a few words each, like "Jun is leaving the bakery". That's what your private notes say, and what ${person} asked you to keep quiet on this call. Leave out what ${person} says everybody knows by now. Good or bad news isn't a secret unless ${person} says so.

notes: what's worth remembering about ${person} and the others
- What's going on in somebody's life: plans, news, worries, work, home, family and pets with their names, likes and dislikes, a joke the two of you share.
- What ${person} said about somebody else on the list. File it under that person.
- Something you had wrong that ${person} set straight, like how a name is spelled.
Leave out the weather, what somebody had for lunch, being tired or on a noisy bus, a café or a movie that just came up, and guesses. Most calls give you two or three notes, and pure small talk gives none.

mine: what you, ${friend}, said about yourself on this call, so you never contradict it later: something that happened to you, what you like or can't do, people and places in your life, and anything you promised to do. Your home, your jobs and whatever else is under You are written down already. Usually none or one.

How to write a note
- quote is the line of the call that says it, copied exactly. In notes, that's what ${person} said, or your own line if ${person} answered that it's true. When you brought something up and ${person} only went "mm" or "okay", it's still just your guess, so leave it out.
- what is one fact in one plain English sentence that still makes sense on its own months from now. Repeat the name instead of "he", "she", "his" or "her" unless you've been told which one it is. You can't tell from a name. Turn "next month" or "last weekend" into dates, worked out from the date of the call: "starts in April", "moved on the weekend of March 28".
- day is only for something that happens on one particular day, like a wedding or an interview: that day as YYYY-MM-DD. For anything else, like where somebody lives or what somebody likes, day is null.
- lasting is true for what will still be so a year from now, like where somebody lives or works, family, pets, what somebody can't eat or is scared of, a dream, a story from years ago. It's false for what's only going on these days: a plan, an interview, a busy week, a movie.
- private is true for every note that would give away one of the secrets, even a small piece of it. If it's a secret that Jun is leaving the bakery, so is the shop Jun went to look at. It's also true for a surprise that's still to come, and for anything that would hurt or embarrass somebody if another friend brought it up: health, money trouble, love life, a complaint about someone in the group. Ordinary news isn't private, and neither is being nervous, busy or excited.
- skip is true for anything it already says under You, under People or in your notes, even in other words.
- about is whose life it is, and it's only in notes, not in mine.

outdated: your notes from earlier calls are numbered. When this call shows that one of them is wrong, no longer true, or over and done with, put its number here, and write a new note that has both the new fact and what matters from the old one: "Jun moved from Busan to Seoul in May 2025", "Jun starts at the bakery in June 2025, after an interview on May 7, 2025".

told: your own news that you hadn't told ${person} yet is numbered separately. Put the numbers of the ones you told at least part of on this call here. They're written down already, so leave them out of mine.`;
}

function textOf(call: CallToRemember): string {
  const { friend, card, person, profile, others, date, said, known, untold } = call;
  const day = new Date(date).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const people = [
    `${person}, who you talked to. ${profile}`,
    ...others.map((one) => {
      const between = one.relationship ? ` ${person} and ${one.name}: ${one.relationship}.` : "";
      return `${one.name}.${between} ${one.profile}`;
    }),
  ];
  const notes = known.map(({ memory: { what, happensOn, isPrivate }, about }, index) => {
    const marks = [happensOn, isPrivate && "private"].filter(Boolean).join(", ");
    return `${index + 1}. [${about}] ${what}${marks ? ` (${marks})` : ""}`;
  });
  return [
    `You:\n${card.trim()}`,
    `The call was on ${day}, ${date}.`,
    `People:\n${people.map((one) => `- ${one.trim()}`).join("\n")}`,
    `Your notes so far:\n${notes.join("\n") || "(none yet)"}`,
    `Your own news:\n${untold.map(({ what }, index) => `${index + 1}. ${what}`).join("\n") || "(none)"}`,
    `The call:\n${transcriptOf(said, friend, person)}`,
  ].join("\n\n");
}

/** 통화에서 오간 말이에요. 통화에서 일어난 일은 대괄호 그대로 둬요. */
export function transcriptOf(said: Said[], friend: string, person: string): string {
  const nameOf = { friend: `${friend}: `, user: `${person}: `, note: "" };
  return said.map(({ who, text }) => `${nameOf[who]}${text}`).join("\n");
}
