import { z } from "zod";
import { isDuplicate } from "../database/database.ts";
import { newsOf, removeNews, toldTo, writeNews } from "../friends/news.ts";
import { changeFriend, type Friend } from "../group/friends.ts";
import { daysAfter, localDate } from "../group/local-time.ts";
import { peopleIn } from "../group/people.ts";
import { renameInTexts } from "../group/rename.ts";
import { Refusal } from "../refusal.ts";
import { friend, friendNamed, labelOf, refuseSharedName, spokenName } from "./named.ts";
import { type Tool, tool } from "./tool.ts";

const PAST_DAYS = 21;

export const friendTools: Tool[] = [
  tool({
    name: "get_friend",
    description:
      "친구 한 명을 자세히 봐요. 캐릭터 카드와 지난 3주의 생활 이야기, 그 이야기를 누구에게 했는지가 나와요. told_to에 없는 사용자에게는 미리 알려 주지 말고, 전화해서 물어볼 거리만 귀띔해요.",
    input: z.object({
      friend,
      include_upcoming: z
        .boolean()
        .describe(
          "앞으로 생길 일까지 봐요. 이야기를 이어 쓸 때만 켜요. not_yet이 붙은 일은 친구도 아직 몰라서, 사용자에게 미리 말하지 않아요.",
        )
        .optional(),
    }),
    effect: "reads",
    async run({ friend, include_upcoming }, desk) {
      const found = await friendNamed(desk, friend);
      const today = localDate(new Date(), desk.group.timezone);
      const nameOf = new Map(
        (await peopleIn(desk.db, desk.group.id)).map((one) => [one.id, labelOf(one)]),
      );
      const told = await toldTo(desk.db, found.id);
      const news = (await newsOf(desk.db, found.id)).filter(
        ({ since }) =>
          since >= daysAfter(today, -PAST_DAYS) && (include_upcoming || since <= today),
      );
      return {
        ...profileOf(found),
        news: news.map(({ id, topic, since, what }) => ({
          id,
          since,
          topic,
          what,
          ...(since > today
            ? { not_yet: true }
            : { told_to: (told.get(id) ?? []).map((person) => nameOf.get(person)) }),
        })),
      };
    },
  }),
  tool({
    name: "change_friend",
    description:
      "친구를 바꿔요. 바꿀 것만 적어요. 이름, 성격, 말투, 목소리는 사용자가 정한 것이라 사용자가 원할 때만 바꿔요.",
    input: z.object({
      friend,
      name: spokenName.describe("영어 글자로 적어요.").optional(),
      phone: z
        .string()
        .nullable()
        .describe("전화 사업자에게서 받은 이 친구의 번호. 비우려면 null")
        .optional(),
      voice_id: z.string().describe("ElevenLabs 목소리 id").optional(),
      card: z
        .string()
        .min(1)
        .describe(
          "친구가 누구인지 알려 주는 영어 글. 전부 새 글로 바뀌니 get_friend로 지금 글을 먼저 봐요. 친구에게 말하듯 You are …로 써요. learner, lesson, practice 같은 말을 넣으면 친구가 선생님처럼 굴어요. 원래 아는 사용자가 있으면 goes_by와 어떤 사이인지 적어요. 카드에 없는 사용자와는 첫 통화에서 처음 만난 사이로 인사해요.",
        )
        .optional(),
    }),
    effect: "writes",
    async run({ friend, name, voice_id, ...rest }, desk) {
      const { id, name: before } = await friendNamed(desk, friend);
      await refuseSharedName(desk, { id, goesBy: name, name });
      const changing = desk.db.transaction(async (db) => {
        if (name) await renameInTexts(db, desk.group.id, before, name);
        return changeFriend(db, { id }, { ...rest, name, voiceId: voice_id });
      });
      const changed = await changing.catch((error) => {
        if (!isDuplicate(error)) throw error;
        throw new Refusal("다른 친구가 이미 쓰는 이름이나 번호예요.", "다른 것으로 적어 주세요.");
      });
      await desk.switchboard.refreshPhones();
      return profileOf(changed);
    },
  }),
  tool({
    name: "write_news",
    description:
      "친구의 생활에 새 일을 적어요. 친구는 그날부터 이 일을 알고, 통화하다 자연스럽게 꺼내요. 이어지는 이야기는 topic을 같게 적어요. topic과 날이 모두 같은 이야기가 이미 있으면 새 글로 바뀌고, 앞의 것을 들은 사람에게도 다시 이야기해요. 사용자의 생활이나 계절과 이어지는 작은 일이 이야기하기 좋아요. get_overview의 news_until이 가까워지면 몇 주 치를 이어서 써 주세요.",
    input: z.object({
      friend,
      news: z
        .array(
          z.object({
            topic: z
              .string()
              .min(1)
              .describe("이어지는 이야기를 묶는 짧은 영어 이름. 예: cat stickers"),
            since: z.iso.date().describe("이 일이 있는 날. YYYY-MM-DD"),
            what: z
              .string()
              .min(1)
              .describe(
                "친구가 직접 말하듯 영어 일인칭으로 두세 문장. 이미 쓰인 이야기와 어긋나지 않게 get_friend를 include_upcoming으로 먼저 봐요.",
              ),
          }),
        )
        .min(1)
        .max(30),
    }),
    effect: "writes",
    async run({ friend, news }, { db, ...desk }) {
      const found = await friendNamed({ db, ...desk }, friend);
      return db.transaction(async (db) => {
        const written = [];
        for (const one of news) {
          const { id, since, topic } = await writeNews(db, found.id, one);
          written.push({ id, since, topic });
        }
        return written;
      });
    },
  }),
  tool({
    name: "remove_news",
    description: "친구의 생활 이야기 하나를 지워요. id는 get_friend에 나와요.",
    input: z.object({ friend, id: z.uuid() }),
    effect: "erases",
    async run({ friend, id }, desk) {
      const found = await friendNamed(desk, friend);
      if (!(await removeNews(desk.db, found.id, id))) {
        throw new Refusal("그런 이야기가 없어요.", "get_friend에 나온 id를 적어 주세요.");
      }
      return "지웠어요.";
    },
  }),
];

function profileOf({ name, gender, phone, voiceId, card }: Friend) {
  return { name, gender, phone, voice_id: voiceId, card };
}
