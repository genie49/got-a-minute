// 공개 레포에 올라가면 안 되는 것을 찾는 규칙이에요. git 훅과 테스트가 함께 써요.

export interface Problem {
  /** 무엇이 문제이고 어떻게 고치는지 */
  rule: string;
  /** 문제가 있는 파일과 줄, 또는 커밋 */
  where: string;
}

export const PHONE =
  "실제 전화번호로 보여요. 번호는 .env에 두고, 예시에는 010-1234-5678이나 +1 202-555-0123처럼 배정되지 않는 번호를 써요.";
export const SECRET =
  "키나 비밀번호로 보여요. .env로 옮기고, 이미 push한 값이면 새로 발급받아요. 지어낸 값이면 값 안에 example을 넣어요.";
export const PRIVATE_FILE =
  "환경 변수, 녹음, 통화 기록, 로컬 DB로 보이는 파일이에요. `git restore --staged <파일>`로 커밋에서 빼요. 실행 중에 생긴 데이터는 data/에 두고, 지어낸 예시면 파일 이름에 .example을 넣어요.";

const PHONES = [
  // 국제 표기: +82 10-1234-5678, +12025550123
  /(?<![\w+])\+[1-9][-\d. ()]{6,18}\d(?!\w)/g,
  // 한국: 010-1234-5678, 01012345678, 821012345678, 그리고 02·031·070·050X·8270으로 시작하는 번호
  /(?<![\w.+-])(?:82[-. ]?[17]0|0(?:1[016-9]|2|[3-6][1-5]|70|50\d))[-. )]{0,3}\d{3,4}[-. ]{0,3}\d{4}(?![\w-])/g,
  // 북미: (202) 555-0123, 1-202-555-0123, 12025550123. 구분자가 없는 10자리는 다른 숫자와
  // 헷갈려서 보지 않아요.
  /(?<![\w.+-])1[2-9]\d{2}[2-9]\d{6}(?![\w-])/g,
  /(?<![\w.+-])(?:1[-. ])?\(?[2-9]\d{2}\)?[-. ]{1,2}[2-9]\d{2}[-. ]\d{4}(?![\w-])/g,
];

/** 누구에게도 배정되지 않아서 예시로 써도 되는 번호예요. */
const EXAMPLE_PHONES = [
  // 한국은 010 뒤가 0000~1999인 번호를 배정하지 않아요.
  /^(?:82)?0?10[01]\d{7}$/,
  // 북미는 지역번호 555를 배정하지 않고, 555-0100~0199를 가상 번호로 남겨 둬요.
  /^1?(?:555\d{7}|[2-9]\d{2}55501\d{2})$/,
];

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  // 앞머리로 알아볼 수 있는 키예요. 새 서비스를 쓰기 시작하면 그 키의 모양을 더해요.
  /\b(?:sk|rk|gsk|xai|hf|npm|gh[opsur]|github_pat|xox[abeprs]|xapp|whsec)[-_](?=[\w-]*\d)[\w-]{20,}/,
  /\b(?:AIza[\w-]{35}|A[KS]IA[A-Z\d]{16}|(?:AC|SK)[\da-f]{32})\b/,
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/,
  // 이름이 비밀값인데 긴 값을 바로 적은 줄이에요: `apiKey: "…"`, `AUTH_TOKEN=…`
  /(?:api[-_]?key|access[-_]?key|secret|token|password)["'`]?\s*[:=]\s*["'`](?=[^"'`]*\d)[\w+/.=~-]{20,}["'`]/i,
  /^\s*(?:export\s+)?\w*(?:KEY|SECRET|TOKEN|PASSWORD)\w*=["']?(?=\S*\d)[\w+/.=~-]{20,}["']?\s*$/,
];

const PRIVATE_FILES = [
  /(^|\/)\.env(\.|$)/,
  /^data\//,
  /\.(aac|aiff?|alaw|amr|flac|m4a|mp3|mp4|ogg|opus|pcm|ulaw|wav|webm)$/i,
  /\.(db|sqlite3?)(-\w+)?$/i,
  // 이름이 통화 기록인 데이터 파일이에요. 같은 이름의 코드, 문서, 스킬은 괜찮아요.
  /^(?!(docs|\.agents)\/.*\.md$).*(call[-_]?log|recording|transcript|녹음|녹취|통화).*\.(csv|jsonl?|log|md|srt|txt|vtt)$/i,
];

function hasPhone(text: string): boolean {
  // 모델은 번호를 끊을 때 하이픈이나 공백과 모양만 비슷한 글자를 쓰기도 해요.
  const plain = text.replace(/[\u2010-\u2015\u2212\u00a0\u202f]/g, " ");
  return PHONES.flatMap((pattern) => plain.match(pattern) ?? [])
    .map((match) => match.replace(/\D/g, ""))
    .some(
      (digits) => digits.length >= 8 && !EXAMPLE_PHONES.some((example) => example.test(digits)),
    );
}

function hasSecret(line: string): boolean {
  return SECRETS.some((pattern) => {
    const match = line.match(pattern);
    return match !== null && !/example/i.test(match[0]);
  });
}

/** 찾은 값은 터미널이나 대화 기록에 다시 남지 않게 위치만 알려 줘요. */
export function findInText(text: string, where: string): Problem[] {
  return text.split("\n").flatMap((line, index) => {
    const at = `${where}:${index + 1}`;
    return [
      ...(hasPhone(line) ? [{ rule: PHONE, where: at }] : []),
      ...(hasSecret(line) ? [{ rule: SECRET, where: at }] : []),
    ];
  });
}

export function findInFile(path: string, content: Buffer): Problem[] {
  // macOS는 한글 파일 이름을 자모로 풀어 주기도 해요.
  const name = path.normalize("NFC");
  const isPrivate =
    PRIVATE_FILES.some((pattern) => pattern.test(name)) && !/\.example(\.[^/]*)?$/.test(name);
  const isBinary = content.includes(0);
  return [
    ...(isPrivate ? [{ rule: PRIVATE_FILE, where: path }] : []),
    ...(hasPhone(name) ? [{ rule: PHONE, where: path }] : []),
    ...(isBinary ? [] : findInText(content.toString(), path)),
  ];
}
