import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { findInFile, findInText, PHONE, PRIVATE_FILE, SECRET } from "./leaks.ts";

// 이 파일도 검사를 받아요. 진짜처럼 보이는 값은 `|`로 끊어 적고 실행할 때 이어 붙여요.
const real = (text: string) => text.replaceAll("|", "");
const rulesIn = (text: string) => findInText(text, "파일").map(({ rule }) => rule);
const rulesFor = (path: string) => findInFile(path, Buffer.from("")).map(({ rule }) => rule);

test("실제 전화번호로 보이는 값을 찾아요", () => {
  for (const phone of [
    "+82 10-23|45-6789",
    "+8210|23456789",
    "010-23|45-6789",
    "010 23|45 6789",
    "010 - 23|45 - 6789",
    "010|23456789",
    "8210|23456789",
    "02)3|45-6789",
    "(031) 23|4-5678",
    "070-23|45-6789",
    "8270|23456789",
    "82-70-23|45-6789",
    "031-555|-0123",
    "+1 212|-867-5309",
    "+1212|8675309",
    "1212|8675309",
    "(212) 86|7-5309",
    "1-212-86|7-5309",
    "+44 20 79|46 0958",
    "010\u201123|45\u20116789",
    "+82\u202f10\u202f23|45\u202f6789",
  ]) {
    assert.deepEqual(rulesIn(real(`call("${phone}")`)), [PHONE], phone);
  }
  assert.deepEqual(rulesFor(real("friends/010|23456789.json")), [PHONE]);
});

test("배정되지 않는 번호와 전화번호가 아닌 숫자는 지나가요", () => {
  for (const text of [
    "010-1234-5678",
    "010-0000-0000",
    "+82 10-1234-5678",
    "+821000000001",
    "+1 202-555-0123",
    "(202) 555-0199",
    "12025550123",
    "+15551234567",
    "2026-12-25T09:30:00+09:00",
    "1766622600000",
    "4294967296",
    "192.168.0.100:8080",
    "550e8400-e29b-41d4-a716-446655440000",
    "pnpm@12.15.0+sha512.12345678901234567890",
  ]) {
    assert.deepEqual(rulesIn(text), [], text);
  }
});

test("키와 비밀번호로 보이는 값을 찾아요", () => {
  for (const secret of [
    "sk-|proj-a1B2c3D4e5F6g7H8i9J0",
    "sk_|0123456789abcdef0123456789abcdef",
    "ghp_|a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6",
    "whsec_|a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6",
    "AIza|SyA1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q",
    "AKIA|1234567890ABCDEF",
    "AC|0123456789abcdef0123456789abcdef",
    "-----BEGIN |OPENSSH PRIVATE KEY-----",
    "eyJhbGciOiJI|UzI1NiJ9.eyJzdWIiOiIx|MjM0NTY3ODkwIn0.dozjgNryP4J3jVmN",
    'const apiKey = "|a1b2c3d4e5f6a7b8c9d0"',
    '"auth_token": "|a1b2c3d4e5f6a7b8c9d0"',
    "VOICE_API_KEY=|a1b2c3d4e5f6a7b8c9d0",
  ]) {
    assert.deepEqual(rulesIn(real(secret)), [SECRET], secret);
  }
});

test("지어낸 키와 키를 읽는 코드는 지나가요", () => {
  for (const text of [
    'const apiKey = "sk-example-00000000000000000000"',
    "const apiKey = process.env.VOICE_API_KEY_V2;",
    "const token = createSessionTokenV2FromRequest(request);",
    "VOICE_API_KEY=",
    'password: "replace-this-value-please"',
  ]) {
    assert.deepEqual(rulesIn(text), [], text);
  }
});

test("환경 변수, 녹음, 통화 기록, 로컬 DB 파일을 찾아요", () => {
  for (const path of [
    ".env",
    ".env.local",
    "apps/server/.env",
    "data/anything.txt",
    "out/call.WAV",
    "recordings/2026-12-25.json",
    "tmp/transcript-1.md",
    "docs/transcript.json",
    "logs/call-log.jsonl",
    "통화기록.txt",
    "통화기록.txt".normalize("NFD"),
    "friends.sqlite",
    "friends.db-wal",
  ]) {
    assert.deepEqual(rulesFor(path), [PRIVATE_FILE], path);
  }
});

test("지어낸 예시 파일, 코드, 문서는 지나가요", () => {
  for (const path of [
    ".env.example",
    "fixtures/transcript.example.json",
    "fixtures/greeting.example.wav",
    "src/transcript.ts",
    "src/data/friends.ts",
    "docs/decisions/0002-call-recording.md",
    ".agents/skills/call-recording/SKILL.md",
  ]) {
    assert.deepEqual(rulesFor(path), [], path);
  }
});

test("이 레포의 파일은 모두 검사를 통과해요", () => {
  const root = join(import.meta.dirname, "..");
  const list = ["ls-files", "--cached", "--others", "--exclude-standard", "-z"];
  const paths = execFileSync("git", list, { cwd: root, encoding: "utf8" }).split("\0");
  const files = paths.filter(
    (path) => path && lstatSync(join(root, path), { throwIfNoEntry: false })?.isFile(),
  );
  assert.deepEqual(
    files.flatMap((path) => findInFile(path, readFileSync(join(root, path)))),
    [],
  );
});
