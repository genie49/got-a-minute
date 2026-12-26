-- 친구에게 요즘 있는 일이에요. 통화 전에 미리 써 둬서 그룹의 모두가 같은 이야기를 들어요.
create table news (
  id uuid primary key default gen_random_uuid(),
  friend_id uuid not null references friends on delete cascade,
  -- 며칠에 걸쳐 이어지는 이야기를 묶는 이름이에요.
  topic text not null,
  -- 이날부터 친구가 아는 일이에요. 오지 않은 날의 소식은 친구에게 보여 주지 않아요.
  since date not null,
  -- 친구가 직접 말하듯 영어 일인칭으로 적어요.
  what text not null,
  created_at timestamptz not null default now(),
  unique (friend_id, topic, since)
);

-- 어느 소식을 누구에게 이미 말했는지예요. 같은 이야기를 두 번 꺼내지 않으려고 봐요.
create table told (
  news_id uuid not null references news on delete cascade,
  person_id uuid not null references people on delete cascade,
  call_id uuid references calls on delete set null,
  primary key (news_id, person_id)
);
