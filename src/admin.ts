// 그룹을 만들고 API 키를 다루고 녹음을 켜는 명령이에요. 그 밖의 모든 일은 호스트가 MCP로 해요.
import { connect, type Database } from "./database/database.ts";
import { migrate } from "./database/migrate.ts";
import { addStarterFriends } from "./friends/starters.ts";
import { createGroup, groupsIn, renewKey } from "./group/groups.ts";
import { localDate } from "./group/local-time.ts";
import { changePerson, personWithPhone } from "./group/people.ts";
import { setting } from "./setting.ts";

const HOW_TO = `그룹을 만들고 API 키를 다루고 녹음을 켜요.

  pnpm admin new-group <이름>           그룹과 두 친구를 만들고 API 키를 보여 줘요.
  pnpm admin groups                     그룹 목록을 봐요.
  pnpm admin renew-key <그룹 id>        키가 샜을 때 새 키로 바꿔요. 예전 키는 바로 못 써요.
  pnpm admin record <전화번호>          녹음해도 된다고 본인이 말한 사람의 통화를 녹음해요.
  pnpm admin stop-recording <전화번호>  다음 통화부터 녹음하지 않아요.`;

const COMMANDS: Record<string, (db: Database, argument: string) => Promise<void>> = {
  async "new-group"(db, name) {
    const { group, key } = await db.transaction(async (db) => {
      const made = await createGroup(db, name);
      await addStarterFriends(db, made.group.id, localDate(new Date(), made.group.timezone));
      return made;
    });
    console.log(`그룹을 만들었어요: ${group.name} (${group.id})`);
    showKey(key);
  },
  async groups(db) {
    for (const { id, name } of await groupsIn(db)) console.log(`${id}  ${name}`);
  },
  async "renew-key"(db, groupId) {
    showKey(await renewKey(db, groupId));
  },
  async record(db, phone) {
    await setRecording(db, phone, true);
  },
  async "stop-recording"(db, phone) {
    await setRecording(db, phone, false);
  },
};

async function setRecording(db: Database, phone: string, isRecorded: boolean): Promise<void> {
  let changed = 0;
  for (const group of await groupsIn(db)) {
    const person = await personWithPhone(db, group.id, phone);
    if (!person) continue;
    await changePerson(db, person, { isRecorded });
    console.log(`${person.name}: 다음 통화부터 녹음${isRecorded ? "해요" : "하지 않아요"}.`);
    changed += 1;
  }
  if (!changed) throw new Error("이 번호를 쓰는 사람이 없어요.");
}

function showKey(key: string): void {
  console.log(`API 키: ${key}\n이 키는 다시 볼 수 없으니 지금 호스트에 넣어 주세요.`);
}

const [command = "", ...words] = process.argv.slice(2);
const argument = words.join(" ");
const run = COMMANDS[command];
if (!run || (command !== "groups" && !argument)) {
  console.log(HOW_TO);
  process.exit(1);
}
const db = connect({ connectionString: setting("DATABASE_URL") });
await migrate(db);
await run(db, argument);
await db.close();
