import pg from "pg";
import { embed } from "../../lab/model.ts";
import type { Call } from "../calls.ts";
import { type Engine, shelf } from "../engine.ts";
import type { Question, Story } from "../stories.ts";

const DATABASE = "postgresql://memlab:memlab@127.0.0.1:55440/baseline";
const MOST_HITS = 6;

/** 받아 적은 말을 그대로 두고, 뜻과 글자가 비슷한 곳을 앞뒤 말과 함께 찾아요. */
export class Turns implements Engine {
  private readonly pool = new pg.Pool({ connectionString: DATABASE });
  private ready: Promise<unknown> | undefined;

  async keep(one: Story, call: Call): Promise<void> {
    this.ready ??= this.pool.query(`
      drop table if exists said;
      create table said (
        shelf text, date text, nth int, line text, embedding vector(1024),
        primary key (shelf, date, nth)
      )`);
    await this.ready;
    const lines = call.said.map(
      ({ who, text }) => `${who === "friend" ? call.friend : call.person}: ${text}`,
    );
    // 앞말과 함께 재야 "She did!" 같은 말도 무슨 뜻인지 남아요.
    const vectors = await embed(
      lines.map((line, index) => `${lines[index - 1] ?? ""}\n${line}`.trim()),
      "03 turns 임베딩",
    );
    for (const [nth, line] of lines.entries()) {
      await this.pool.query("insert into said values ($1, $2, $3, $4, $5)", [
        shelf(one, call.friend),
        call.date,
        nth,
        line,
        JSON.stringify(vectors[nth]),
      ]);
    }
  }

  async find(one: Story, { friend, text }: Question): Promise<string> {
    const [vector] = await embed([text], "03 turns 임베딩");
    const { rows } = await this.pool.query<{ line: string }>(
      `with near as (
         select date, nth, row_number() over (order by embedding <=> $2::vector) as rank
         from said where shelf = $1 order by embedding <=> $2::vector limit 20
       ), alike as (
         select date, nth, row_number() over (order by word_similarity($3, line) desc) as rank
         from said where shelf = $1 and word_similarity($3, line) > 0.15
         order by word_similarity($3, line) desc limit 20
       ), best as (
         select date, nth from (select * from near union all select * from alike) as both_ways
         group by date, nth order by sum(1.0 / (60 + rank)) desc limit $4
       )
       select distinct said.date, said.nth, said.date || ' ' || said.line as line from said
       join best on said.date = best.date and said.nth between best.nth - 1 and best.nth + 1
       where shelf = $1 order by said.date, said.nth`,
      [shelf(one, friend), JSON.stringify(vector), text, MOST_HITS],
    );
    return rows.map(({ line }) => line).join("\n");
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
