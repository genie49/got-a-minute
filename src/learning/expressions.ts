import { readFile } from "node:fs/promises";
import { type Database, only } from "../database/database.ts";
import type { Person } from "../group/people.ts";
import { anyFormOf } from "./word-forms.ts";

/** 통화에 자연스럽게 섞을 표현이에요. */
export interface Expression {
  id: string;
  /** 비어 있으면 모두가 함께 쓰는 기본 목록의 표현이에요. */
  groupId: string | null;
  /** 이 사람이 통화에서 막혔던 말이면 그 사람이에요. */
  personId: string | null;
  /** 바꿔 넣을 자리는 …로 적어요. */
  say: string;
  pattern: string | null;
  meaning: string;
  useWhen: string;
  kind: string;
  /** 1이 가장 쉽고 4가 가장 어려워요. */
  level: number;
  tests: string[];
  example: string;
  isRetired: boolean;
}

export type NewExpression = Pick<Expression, "say" | "meaning"> &
  Partial<
    Pick<Expression, "personId" | "pattern" | "useWhen" | "kind" | "level" | "tests" | "example">
  >;

/** 바꿔 넣을 자리예요. 한국어로 배울 때는 "look forward to ~ing"처럼 적기도 해요. */
const BLANK = /…|\.{3}|~/g;

/** 문장부호나 앞뒤의 …만 다르면 같은 표현이에요. "so … that"과 "so that"은 서로 다른 말이에요. */
export function isSameSay(one: string, other: string): boolean {
  const lettersOf = (say: string) => {
    const parts = say.toLowerCase().split(BLANK);
    return parts.map((part) => part.replace(/[^\p{L}\p{N}]/gu, "")).filter(Boolean);
  };
  return lettersOf(one).join("…") === lettersOf(other).join("…");
}

/** 사전에 적는 꼴로 바꾸거나 빈자리를 채울 때 붙는 낱말이에요. */
const FILLING = ["i", "be", "have", "it", "ing"];

/**
 * 이미 있는 표현을 조금 다르게 적은 것인지예요. "running late!"나 "be running late"는 "I'm running late"예요.
 * 통화에서 찾을 때처럼 찾아보고, 나머지 낱말도 모두 그 표현의 것인지 봐요.
 */
export function covers(expression: Pick<Expression, "say" | "pattern">, say: string): boolean {
  if (isSameSay(expression.say, say)) return true;
  // 정규식은 뜻이 다른 말을 걸러 내게 다듬었지만, 그냥 적어 넣은 표현은 "have … to do with"가 "have nothing to do
  // with"까지 찾아요.
  if (!expression.pattern) return false;
  const own = new Set([...wordsIn(expression.say), ...FILLING]);
  // "can't stand …"처럼 빈자리에 무엇이 와야만 찾는 표현도 있어서, 아무 낱말이나 넣어서도 봐요.
  return [say, say.replaceAll(BLANK, "it")].some((text) => {
    const found = findIn(expression, text);
    const left = found && straight(text).replace(found, " ");
    return left !== undefined && wordsIn(left).every((word) => own.has(word));
  });
}

/** 사용자가 쓰려다 막힌 말처럼, 어느 종류인지 정하지 않은 표현이에요. */
const OWN_WORDS = "own words";
const CATALOGUE = new URL("./expressions.tsv", import.meta.url);

const COLUMNS = `id, group_id as "groupId", person_id as "personId", say, pattern, meaning,
  use_when as "useWhen", kind, level, tests, example, is_retired as "isRetired"`;

/** 기본 목록을 읽어요. 첫 줄은 칸 이름이에요. */
export async function catalogue(): Promise<NewExpression[]> {
  const [, ...lines] = (await readFile(CATALOGUE, "utf8")).trimEnd().split("\n");
  return lines.map((line) => {
    const [say = "", pattern = "", meaning = "", useWhen = "", kind = "", level, tests, example] =
      line.split("\t");
    return {
      say,
      pattern,
      meaning,
      useWhen,
      kind,
      level: Number(level),
      tests: tests?.split(",") ?? [],
      example: example ?? "",
    };
  });
}

/** 데이터베이스의 기본 목록을 파일과 같게 맞춰요. 서버가 켜질 때마다 불러요. */
export async function syncCatalogue(db: Database): Promise<void> {
  const rows = JSON.stringify(await catalogue());
  await db.transaction(async (db) => {
    await db.query(
      `insert into expressions (say, pattern, meaning, use_when, kind, level, tests, example)
       select say, pattern, meaning, "useWhen", kind, level, tests, example
       from jsonb_to_recordset($1::jsonb) as rows (say text, pattern text, meaning text,
         "useWhen" text, kind text, level int, tests text[], example text)
       on conflict (group_id, person_id, say) do update set pattern = excluded.pattern,
         meaning = excluded.meaning, use_when = excluded.use_when, kind = excluded.kind,
         level = excluded.level, tests = excluded.tests, example = excluded.example,
         is_retired = false`,
      [rows],
    );
    await db.query(
      `update expressions set is_retired = true where group_id is null
         and say not in (select say from jsonb_to_recordset($1::jsonb) as rows (say text))`,
      [rows],
    );
  });
}

/** 같은 표현이 이미 있으면 내용을 새로 적고, 뺐던 표현이면 다시 넣어요. */
export async function addExpression(
  db: Database,
  groupId: string,
  expression: NewExpression,
): Promise<Expression> {
  return only(
    await db.query<Expression>(
      `insert into expressions
         (group_id, person_id, say, pattern, meaning, use_when, kind, level, tests, example)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (group_id, person_id, say) do update set pattern = excluded.pattern,
         meaning = excluded.meaning, use_when = excluded.use_when, kind = excluded.kind,
         level = excluded.level, tests = excluded.tests, example = excluded.example,
         is_retired = false
       returning ${COLUMNS}`,
      [
        groupId,
        expression.personId ?? null,
        expression.say,
        expression.pattern ?? null,
        expression.meaning,
        expression.useWhen ?? "",
        expression.kind ?? OWN_WORDS,
        expression.level ?? 2,
        expression.tests ?? [],
        expression.example ?? "",
      ],
    ),
  );
}

/**
 * 이 사람이 배울 수 있는 표현이에요. 기본 목록, 그룹이 넣은 것, 본인이 막혔던 말이 모두 들어 있어요. id가
 * null이면 그룹 모두에게 섞는 것만이에요.
 */
export async function expressionsFor(
  db: Database,
  person: Pick<Person, "groupId"> & { id: string | null },
): Promise<Expression[]> {
  return db.query<Expression>(
    `select ${COLUMNS} from expressions
     where not is_retired and (group_id is null or group_id = $2)
       and (person_id is null or person_id = $1)
     order by created_at, say`,
    [person.id, person.groupId],
  );
}

/** 더는 섞지 않아요. 배운 기록은 남아요. */
export async function retireExpression(db: Database, id: string): Promise<void> {
  await db.query("update expressions set is_retired = true where id = $1", [id]);
}

/** 이 글에서 표현을 쓴 부분을 찾아요. 없으면 undefined예요. "burned out이야"처럼 한국어가 바로 붙기도 해요. */
export function findIn(expression: Pick<Expression, "say" | "pattern">, text: string) {
  const pattern = expression.pattern ?? patternOf(expression.say);
  const whole = new RegExp(`\\b(?:${pattern})(?![\\p{Script=Latin}\\p{N}])`, "iu");
  return whole.exec(straight(text))?.[0];
}

/** "I ran out of …"의 … 자리에는 낱말이 몇 개까지 들어가도 되게 해요. */
function patternOf(say: string): string {
  const parts = straight(say)
    .split(BLANK)
    .map((part, index) => {
      const words = wordsIn(part).map(anyFormOf).join("[^\\p{L}\\p{N}]+");
      // "…ing"처럼 빈자리에 바로 붙은 글자는, 그 자리에 오는 마지막 낱말의 끝이에요.
      return index > 0 && /^[\p{L}']/u.test(part) ? `[\\w'-]+${words}` : words;
    })
    .filter(Boolean);
  return parts.join("(?:\\W+[\\w']+){0,6}\\W+");
}

function wordsIn(text: string): string[] {
  return (
    straight(text)
      .toLowerCase()
      .match(/[\p{L}\p{N}']+/gu) ?? []
  );
}

function straight(text: string): string {
  return text.replaceAll("’", "'");
}
