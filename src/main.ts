import { Switchboard } from "./calls/switchboard.ts";
import { connect } from "./database/database.ts";
import { migrate } from "./database/migrate.ts";
import { createEars } from "./elevenlabs/ears.ts";
import { createVoice } from "./elevenlabs/voice.ts";
import { createHostServer } from "./host/server.ts";
import { createPhones } from "./koreaaitel/phone.ts";
import { syncCatalogue } from "./learning/expressions.ts";
import { createBrain } from "./openrouter/brain.ts";
import { createClerk } from "./openrouter/clerk.ts";
import { setting } from "./setting.ts";

const elevenLabs = { apiKey: setting("ELEVENLABS_API_KEY") };
const openRouter = { apiKey: setting("OPENROUTER_API_KEY") };

const db = connect({ connectionString: setting("DATABASE_URL") });
await migrate(db);
await syncCatalogue(db);

const switchboard = new Switchboard({
  db,
  clerk: createClerk(openRouter),
  turnOnPhone: createPhones({
    apiKey: setting("KAT_API_KEY"),
    accountId: setting("KAT_ACCOUNT_ID"),
  }),
  sensesFor({ voiceId }) {
    const brain = createBrain(openRouter);
    const voice = createVoice({ ...elevenLabs, voiceId });
    return {
      ears: createEars(elevenLabs),
      brain,
      voice,
      close() {
        brain.close();
        voice.close();
      },
    };
  },
});
await switchboard.open();

const server = createHostServer({ db, switchboard });
const port = Number(process.env.PORT ?? 3000);
server.listen(port, () => console.log(`전화를 기다리고 있어요. MCP는 ${port}번 포트의 /mcp예요.`));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    console.log("하고 있는 통화가 끝나면 꺼질게요.");
    server.close();
    await switchboard.close();
    await db.close();
    process.exit();
  });
}
