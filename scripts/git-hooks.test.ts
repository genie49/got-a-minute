import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const OWNER_EMAIL = "121387074+genie49@users.noreply.github.com";

// 이 파일도 검사를 받아요. 진짜처럼 보이는 값은 끊어 적고 실행할 때 이어 붙여요.
const REAL_PHONE = ["010", "2345", "6789"].join("-");
const REAL_KEY = ["sk", "a1b2c3d4e5f6a7b8c9d0e1f2"].join("-");

const temp = mkdtempSync(join(tmpdir(), "git-hooks-"));
after(() => rmSync(temp, { recursive: true, force: true }));
// 바깥 레포를 가리키는 GIT_* 변수와 개인 git 설정을 물려받지 않게 해요.
const env = { PATH: process.env.PATH, HOME: temp, GIT_CONFIG_NOSYSTEM: "1" };

/** 훅을 켜고 첫 커밋을 올린 레포(`work`)와 그 원격(`remote.git`)이에요. 테스트마다 복사해서 써요. */
const template = join(temp, "template");
mkdirSync(join(template, "work/scripts"), { recursive: true });
for (const file of [
  ".githooks",
  ".gitignore",
  "biome.json",
  "package.json",
  "scripts/git-hooks.ts",
  "scripts/leaks.ts",
]) {
  cpSync(join(ROOT, file), join(template, "work", file), { recursive: true });
}
symlinkSync(join(ROOT, "node_modules"), join(template, "work/node_modules"));
for (const command of [
  "init -q --bare ../remote.git",
  "init -q -b main",
  "config user.name genie49",
  `config user.email ${OWNER_EMAIL}`,
  "config core.hooksPath .githooks",
  "remote add origin ../remote.git",
  "add .",
  "commit -q --no-verify -m first",
  "push -q --no-verify origin main",
]) {
  execFileSync("git", command.split(" "), { cwd: join(template, "work"), env });
}

function createRepo(name: string) {
  cpSync(template, join(temp, name), { recursive: true, verbatimSymlinks: true });
  const cwd = join(temp, name, "work");
  const git = (...args: string[]) =>
    new Promise<{ ok: boolean; output: string }>((resolve) => {
      execFile("git", args, { cwd, env }, (error, stdout, stderr) =>
        resolve({ ok: error === null, output: stdout + stderr }),
      );
    });
  const must = async (...args: string[]) => {
    const { ok, output } = await git(...args);
    assert.ok(ok, `git ${args.join(" ")}\n${output}`);
    return output.trim();
  };
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  };
  const read = (path: string) => readFileSync(join(cwd, path), "utf8");
  return { git, must, write, read };
}

describe("git 훅", { concurrency: true }, () => {
  test("정상 커밋은 포맷해서 통과시키고 main에 일반 push도 허용해요", async () => {
    const { must, write, read } = createRepo("normal");
    write("src/한글 이름.ts", "export const a=1\n");
    await must("add", ".");
    await must("commit", "-qm", "새 파일");
    assert.equal(await must("show", "HEAD:src/한글 이름.ts"), "export const a = 1;");
    assert.equal(read("src/한글 이름.ts"), "export const a = 1;\n");
    assert.equal(await must("status", "--porcelain"), "");
    await must("push", "-q", "origin", "main");
  });

  test("공개하면 안 되는 내용과 파일은 커밋을 막아요", async () => {
    const { git, must, write } = createRepo("leaks");
    const head = await must("rev-parse", "HEAD");
    const paths = ["src/call.ts", "docs/메모.md", ".env", "call.wav"];
    write("src/call.ts", `export const to = "${REAL_PHONE}";\n`);
    write("docs/메모.md", `키는 ${REAL_KEY}\n`);
    write(".env", "NAME=value\n");
    write("call.wav", "RIFF\0");
    await must("add", "--force", ...paths);
    const files = await git("commit", "-m", "막혀야 해요");
    assert.ok(!files.ok);
    for (const path of paths) assert.ok(files.output.includes(path), files.output);
    for (const value of [REAL_PHONE, REAL_KEY]) assert.ok(!files.output.includes(value));

    await must("reset", "-q");
    const message = await git("commit", "--allow-empty", "-m", `${REAL_PHONE}로 걸었어요`);
    assert.ok(!message.ok && message.output.includes("커밋 메시지:1"), message.output);
    assert.equal(await must("rev-parse", "HEAD"), head);
  });

  test("작성자나 커미터가 noreply 이메일이 아니면 고치는 방법을 알려 주고 막아요", async () => {
    const { git, must } = createRepo("identity");
    const other = "Other <me@company.example>";
    const author = await git("commit", "--allow-empty", "-m", "a", "--author", other);
    assert.ok(!author.ok && author.output.includes("author me@company.example"), author.output);

    await must("config", "user.email", "me@company.example");
    const both = await git("commit", "--allow-empty", "-m", "a");
    assert.ok(!both.ok && both.output.includes("committer me@company.example"), both.output);
    assert.ok(both.output.includes(`git config user.email ${OWNER_EMAIL}`), both.output);
  });

  test("스테이징한 뒤에 더 고친 파일은 덮어쓰지 않아요", async () => {
    const { git, must, write, read } = createRepo("partial");
    const commitThenEdit = async (staged: string, edited: string) => {
      write("src/a.ts", staged);
      await must("add", ".");
      write("src/a.ts", edited);
      const result = await git("commit", "-m", "일부만");
      assert.equal(read("src/a.ts"), edited);
      return result;
    };
    const messy = await commitThenEdit("export const a=1\n", "export const a=1\nlet b\n");
    assert.ok(!messy.ok && messy.output.includes("src/a.ts"), messy.output);
    assert.equal(await must("show", ":src/a.ts"), "export const a=1");

    const clean = await commitThenEdit("export const a = 1;\n", "export const a=1\nlet b\n");
    assert.ok(clean.ok, clean.output);
    assert.equal(await must("show", "HEAD:src/a.ts"), "export const a = 1;");

    // 경로를 준 커밋은 임시 인덱스를 써요. 포맷하면 진짜 인덱스에 옛 내용이 남아요.
    const byPath = await git("commit", "-m", "경로로", "src/a.ts");
    assert.ok(!byPath.ok && byPath.output.includes("src/a.ts"), byPath.output);
    assert.equal(read("src/a.ts"), "export const a=1\nlet b\n");
  });

  test("훅을 건너뛴 커밋도 push할 때 막아요", async () => {
    const { git, must, write } = createRepo("skipped");
    write("메모.md", `${REAL_PHONE}\n`);
    await must("add", ".");
    await must("commit", "-q", "--no-verify", "-m", `${REAL_PHONE} 적어 두기`);
    write("메모.md", "지웠어요\n");
    await must("commit", "-q", "--no-verify", "-am", "나중에 지운 커밋");
    const inHistory = await git("push", "origin", "main");
    assert.ok(!inHistory.ok);
    assert.match(inHistory.output, /commit \w{7} 메시지:1/);
    assert.match(inHistory.output, /메모\.md:1/);

    await must("reset", "-q", "--hard", "origin/main");
    await must("config", "user.email", "me@company.example");
    await must("commit", "-q", "--no-verify", "--allow-empty", "-m", "다른 작성자");
    await must("tag", "-a", "v1", "-m", "태그");
    const { ok, output } = await git("push", "origin", "v1");
    assert.ok(!ok);
    for (const role of ["author", "committer", "tagger"]) {
      assert.ok(output.includes(`${role} me@company.example`), output);
    }
  });

  test("원격에 올라간 이력을 덮어쓰거나 main을 지우는 push를 막아요", async () => {
    const { git, must } = createRepo("history");
    await must("push", "-q", "origin", "HEAD:refs/heads/topic");
    await must("commit", "-q", "--no-verify", "--amend", "--allow-empty", "-m", "고쳐 쓰기");
    for (const args of [
      ["--force", "origin", "main"],
      ["--force-with-lease", "origin", "HEAD:topic"],
      ["origin", "--delete", "main"],
    ]) {
      const { ok, output } = await git("push", ...args);
      assert.ok(!ok && output.includes("원격에 이미 올라간 커밋"), output);
    }
    await must("push", "-q", "origin", "--delete", "topic");
  });
});
