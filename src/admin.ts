// 그룹을 만들고 API 키를 다루는 명령이에요. 그 밖의 모든 일은 호스트가 MCP로 해요.
import { connect, type Database } from "./database/database.ts";
import { migrate } from "./database/migrate.ts";
import { addStarterFriends } from "./friends/starters.ts";
import { createGroup, groupsIn, renewKey } from "./group/groups.ts";
import { localDate } from "./group/local-time.ts";
import { setting } from "./setting.ts";

const HOW_TO = `그룹을 만들고 API 키를 다뤄요.

  pnpm admin new-group <이름>     그룹과 두 친구를 만들고 API 키를 보여 줘요.
  pnpm admin groups               그룹 목록을 봐요.
  pnpm admin renew-key <그룹 id>  키가 샜을 때 새 키로 바꿔요. 예전 키는 바로 못 써요.`;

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
};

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
