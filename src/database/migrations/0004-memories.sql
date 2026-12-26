-- 친구가 기억하는 일이에요. 친구마다 따로 있어서, 한 친구가 들은 일을 다른 친구는 몰라요.
create table memories (
  id uuid primary key default gen_random_uuid(),
  friend_id uuid not null references friends on delete cascade,
  -- 누구에 대한 일인지예요. 비어 있으면 친구가 자기 이야기를 한 거예요.
  about uuid references people on delete cascade,
  -- 이름을 넣어 혼자 읽어도 알 수 있게 영어로 적어요.
  what text not null,
  -- 그 일이 있거나 있을 날이에요. 지났는지는 읽을 때 날짜로 계산해요.
  happens_on date,
  -- 일 년 뒤에도 그대로일 일이에요. 통화가 쌓여도 이런 일은 늘 보여 줘요.
  is_lasting boolean not null default false,
  -- 본인에게만 꺼내고 다른 사람에게는 말하지 않아요. 아예 보여 주지 않는 방법으로 지켜요.
  is_private boolean not null default false,
  -- 이 일을 말해 준 사람과 통화예요. 호스트가 넣었으면 비어 있어요.
  told_by uuid references people on delete set null,
  call_id uuid references calls on delete set null,
  learned_on date not null,
  -- 바뀌었거나 틀린 것으로 드러난 때예요. 왜 그렇게 알고 있었는지 볼 수 있게 지우지 않아요.
  outdated_at timestamptz,
  -- 그날이 지나서 어떻게 됐는지 들은 일이에요. 날짜는 여전히 맞아서 outdated_at과 따로 둬요.
  is_over boolean not null default false,
  -- 적은 순서예요. 한 통화에서 적은 것끼리는 때가 같아서 따로 세요.
  nth bigint generated always as identity
);
create index on memories (friend_id, about) where outdated_at is null;
create index on memories (call_id);
