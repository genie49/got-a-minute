// `.githooks/`가 부르는 검사예요. 공개 레포로 새거나 원격 이력이 사라지는 일처럼 되돌릴 수
// 없는 것을 막고, 커밋할 파일의 포맷을 맞춰요. 타입과 테스트는 `pnpm verify`와 CI가 봐요.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { findInFile, findInText, type Problem } from "./leaks.ts";

const OWNER_EMAIL = "121387074+genie49@users.noreply.github.com";
const WRONG_IDENTITY = `작성자나 커미터가 genie49의 noreply 이메일이 아니에요. 이 레포에만 아래처럼 설정해요.
    git config user.name genie49
    git config user.email ${OWNER_EMAIL}
  이미 만든 커밋은 설정을 바꾼 뒤 \`git commit --amend --no-edit --reset-author\`로 고쳐요.`;
const REWRITES_HISTORY =
  "원격에 이미 올라간 커밋을 지우는 push예요. `git fetch`로 받아 합치거나, 되돌리는 커밋을 새로 만들어 올려요. 꼭 덮어써야 하면 사용자에게 맡겨요.";
const NOT_FORMATTED =
  "포맷할 것이 남아 있어요. 스테이징한 내용과 작업 파일이 달라질 수 있어 자동으로 바꾸지 않았어요. `pnpm fix`를 실행하고 다시 스테이징해요.";

const BIOME = "node_modules/.bin/biome";
const BIOME_FIX = ["check", "--write", "--files-ignore-unknown=true"];
const NO_COMMIT = /^0+$/;

function git(args: string[], input = ""): Buffer {
  return execFileSync("git", args, { input, maxBuffer: Number.POSITIVE_INFINITY });
}

function gitList(...args: string[]): string[] {
  return git([...args, "-z"])
    .toString()
    .split("\0")
    .filter(Boolean);
}

function stopIfAny(problems: Problem[], advice = ""): void {
  if (problems.length === 0) return;
  for (const [rule, found] of Map.groupBy(problems, (problem) => problem.rule)) {
    console.error(`✗ ${rule}`);
    for (const { where } of found) console.error(`  - ${where}`);
  }
  if (advice) console.error(advice);
  process.exit(1);
}

interface GitObject {
  type: string;
  id: string;
  path: string;
  content: Buffer;
}

/** `객체ID 경로`로 된 줄마다 git에 저장된 내용을 읽어요. */
function readObjects(list: string): GitObject[] {
  const output = git(
    ["cat-file", "--batch=%(objecttype) %(objectname) %(objectsize) %(rest)"],
    list,
  );
  const objects: GitObject[] = [];
  let at = 0;
  while (at < output.length) {
    const lineEnd = output.indexOf("\n", at);
    const header = output.toString("utf8", at, lineEnd);
    at = lineEnd + 1;
    // 서브모듈이 가리키는 커밋은 이 레포에 없어서 내용 없이 `객체ID missing`으로 나와요.
    if (/^\w+ missing$/.test(header)) continue;
    const [type = "", id = "", size = "", ...path] = header.split(" ");
    const end = at + Number(size);
    objects.push({ type, id, path: path.join(" "), content: output.subarray(at, end) });
    at = end + 1;
  }
  return objects;
}

function stagedFiles(): GitObject[] {
  // 항목 하나가 `:이전모드 새모드 이전ID 새ID 상태`와 경로, 두 칸으로 나와요.
  const fields = gitList(
    "diff",
    "--cached",
    "--raw",
    "--no-abbrev",
    "--no-renames",
    "--diff-filter=d",
  );
  const lines = fields.flatMap((field, index) =>
    index % 2 === 0 ? `${field.split(" ")[3]} ${fields[index + 1]}\n` : [],
  );
  return readObjects(lines.join(""));
}

/** 커밋과 태그의 머리말에서 `author 이름 <이메일> 시각` 줄을 찾아요. */
function findWrongIdentity(header: string, where: string): Problem[] {
  return [...header.matchAll(/^(author|committer|tagger) .*<(.*)> \d+ [-+]\d{4}$/gm)]
    .filter(([, , email]) => email !== OWNER_EMAIL)
    .map(([, role, email]) => ({ rule: WRONG_IDENTITY, where: `${where} ${role} ${email}` }));
}

function findInObject({ type, id, path, content }: GitObject): Problem[] {
  if (type === "tree") return [];
  if (type === "blob") return findInFile(path, content);
  const [header = "", ...message] = content.toString().split("\n\n");
  const where = `${type} ${id.slice(0, 7)}`;
  return [
    ...findWrongIdentity(header, where),
    ...findInText(message.join("\n\n"), `${where} 메시지`),
  ];
}

function formatStaged(files: GitObject[]): void {
  if (!existsSync(BIOME)) {
    console.error("✗ 포맷 도구가 없어요. `pnpm install`을 먼저 실행해요.");
    process.exit(1);
  }
  const editedAfterStaging = new Set(gitList("diff", "--name-only", "--no-renames"));
  // `git commit <경로>`는 임시 인덱스로 커밋해요. 여기서 파일을 바꾸면 진짜 인덱스와 어긋나요.
  const usesTemporaryIndex = /next-index-\d+\.lock$/.test(process.env.GIT_INDEX_FILE ?? "");
  const canRewrite = ({ path }: GitObject) => !usesTemporaryIndex && !editedAfterStaging.has(path);

  const rewritable = files.filter(canRewrite).map(({ path }) => path);
  if (rewritable.length > 0) {
    const options = ["--error-on-warnings", "--no-errors-on-unmatched"];
    const result = spawnSync(BIOME, [...BIOME_FIX, ...options, ...rewritable], {
      encoding: "utf8",
    });
    if (result.status !== 0) {
      console.error(result.stdout + result.stderr);
      process.exit(1);
    }
    git(["add", "--", ...rewritable]);
  }

  const needsFormat = ({ path, content }: GitObject) => {
    const args = [...BIOME_FIX, `--stdin-file-path=${path}`];
    const { status, stdout } = spawnSync(BIOME, args, { input: content });
    return status === 0 && !stdout.equals(content);
  };
  const messy = files.filter((file) => !canRewrite(file) && needsFormat(file));
  stopIfAny(messy.map(({ path }) => ({ rule: NOT_FORMATTED, where: path })));
}

function preCommit(): void {
  const files = stagedFiles();
  const identities = ["author", "committer"].map(
    (role) => `${role} ${git(["var", `GIT_${role.toUpperCase()}_IDENT`])}`,
  );
  stopIfAny([
    ...findWrongIdentity(identities.join(""), "지금 설정된"),
    ...files.flatMap(findInObject),
  ]);
  formatStaged(files);
}

function commitMessage(file: string): void {
  // `git commit -v`는 메시지 아래에 변경 내용을 덧붙여요. 그 부분은 메시지가 아니에요.
  const [message = ""] = readFileSync(file, "utf8").split(/^# -+ >8 -+$/m);
  stopIfAny(findInText(message, "커밋 메시지"));
}

/** 훅을 거치지 않고 만든 커밋도 있을 수 있어서, 새로 올라갈 커밋과 파일을 모두 다시 봐요. */
function prePush(remote: string): void {
  const updates = readFileSync(0, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [localId = "", remoteRef = "", remoteId = ""] = line.split(" ").slice(-3);
      return { localId, remoteRef, remoteId };
    });
  const isAncestor = (older: string, newer: string) =>
    spawnSync("git", ["merge-base", "--is-ancestor", older, newer]).status === 0;

  stopIfAny(
    updates
      .filter(({ localId, remoteRef, remoteId }) =>
        NO_COMMIT.test(localId)
          ? remoteRef === "refs/heads/main"
          : !NO_COMMIT.test(remoteId) && !isAncestor(remoteId, localId),
      )
      .map(({ remoteRef }) => ({ rule: REWRITES_HISTORY, where: remoteRef })),
  );

  const pushed = updates.map(({ localId }) => localId).filter((id) => !NO_COMMIT.test(id));
  if (pushed.length === 0) return;
  const objects = git(["rev-list", "--objects", ...pushed, "--not", `--remotes=${remote}`]);
  stopIfAny(
    readObjects(objects.toString()).flatMap(findInObject),
    "아직 올리지 않은 커밋이라 고쳐 써도 돼요. 나중 커밋에서 지워도 이력에 남으니 `git reset --soft <원격 브랜치>`로 되돌려 문제를 빼고 다시 커밋해요.",
  );
}

const [hook, argument = ""] = process.argv.slice(2);
if (hook === "pre-commit") preCommit();
else if (hook === "commit-msg") commitMessage(argument);
else if (hook === "pre-push") prePush(argument);
else throw new Error(`모르는 훅이에요: ${hook}`);
