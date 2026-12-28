import { whatYouRemember } from "../../../src/calls/briefing.ts";
import { spokenDate } from "../../../src/calls/spoken-date.ts";
import { labClerk } from "../../lab/model.ts";
import type { Call } from "../calls.ts";
import { type Engine, startedAt, transcriptOf } from "../engine.ts";
import { asMemory, type Note, relationship, takeFrom } from "../notes.ts";
import type { Question, Story } from "../stories.ts";

/** 아무것도 기억하지 않아요. 기억 없이도 찍어서 맞힐 수 있는 질문을 걸러요. */
export class Nothing implements Engine {
  async keep(): Promise<void> {}

  async all(): Promise<string> {
    return "(nothing)";
  }
}

/** 통화를 지을 때 쓴 사실을 그대로 보여 줘요. 답하는 모델이 낼 수 있는 가장 좋은 점수예요. */
export class Perfect implements Engine {
  async keep(): Promise<void> {}

  async all(one: Story, { friend }: Question): Promise<string> {
    return one.calls
      .filter((call) => call.friend === friend)
      .map(({ person, date, facts }) => {
        const lines = facts.map(({ who, says, truth }) => `- ${who} ${truth ?? says}.`);
        return `Call with ${person} ${spokenDate(date, one.askedOn)}\n${lines.join("\n")}`;
      })
      .join("\n\n");
  }
}

/** 이 친구가 한 통화를 처음부터 끝까지 모두 보여 줘요. */
export class Whole implements Engine {
  private readonly calls = new Map<Story, Call[]>();

  async keep(one: Story, call: Call): Promise<void> {
    this.calls.set(one, [...(this.calls.get(one) ?? []), call]);
  }

  async all(one: Story, { friend }: Question): Promise<string> {
    return (this.calls.get(one) ?? [])
      .filter((call) => call.friend === friend)
      .map(
        (call) =>
          `Call with ${call.person} ${spokenDate(call.date, one.askedOn)}\n${transcriptOf(call)}`,
      )
      .join("\n\n");
  }
}

/** 통화마다 날짜가 붙은 한 줄 기억을 적고, 전화할 때 추려서 보여 줘요. 실제 코드 그대로예요. */
export class Ours implements Engine {
  private readonly clerk = labClerk({ what: "03 ours" });
  private readonly notes = new Map<Story, Note[]>();

  async keep(one: Story, call: Call): Promise<void> {
    const notes = this.notes.get(one) ?? [];
    this.notes.set(one, notes);
    await takeFrom(this.clerk, one, call, notes);
  }

  async all(one: Story, { friend, asker }: Question): Promise<string> {
    return remembered(one, this.notes.get(one) ?? [], friend, asker);
  }
}

export function remembered(one: Story, notes: Note[], friend: string, asker: string): string {
  const mine = notes.filter((note) => note.friend === friend && !note.isOutdated);
  return whatYouRemember({
    group: { ...GROUP, id: one.id },
    person: personNamed(asker),
    others: one.people
      .filter((name) => name !== asker)
      .map((name) => ({ person: personNamed(name), relationship: relationship(one, name, asker) })),
    otherFriend: undefined,
    otherStories: [],
    memories: mine.map(asMemory),
    history: { lastTalkedAt: null, timesTalked: 0, missed: null },
    now: startedAt({ date: one.askedOn }),
  });
}

const GROUP = {
  name: "",
  timezone: "Asia/Seoul",
  callsFrom: "10:00",
  callsUntil: "21:00",
  callsPerDay: 2,
  callMinutes: 10,
  monthlyMinutes: 50,
};

/** 기억은 사람을 이름으로 가리켜서 id도 이름이에요. */
function personNamed(name: string) {
  return {
    id: name,
    groupId: "",
    name,
    goesBy: name,
    phone: "",
    about: "",
    birthday: null,
    hostNotes: "",
    talkSpeed: 100,
    noCalls: null,
    isRecorded: false,
  };
}
