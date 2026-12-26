-- 그룹이 가장 큰 단위예요. 그룹을 지우면 그 안의 모든 것이 함께 지워져요.
create table groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- 키는 만들 때 한 번만 보여 주고, 여기에는 되돌릴 수 없는 값만 남겨요.
  key_hash text not null unique,
  timezone text not null default 'Asia/Seoul',
  calls_from time not null default '10:00',
  calls_until time not null default '21:00',
  calls_per_day int not null default 2 check (calls_per_day between 0 and 10),
  call_minutes int not null default 10 check (call_minutes between 1 and 30),
  monthly_minutes int not null default 50 check (monthly_minutes >= 0),
  created_at timestamptz not null default now(),
  check (calls_from < calls_until)
);

create table people (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups on delete cascade,
  name text not null,
  -- 친구가 전화에서 부르는 이름
  goes_by text not null,
  phone text not null check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  about text not null default '',
  birthday date,
  -- 호스트만 보는 메모
  host_notes text not null default '',
  -- 전화를 쉬는 첫날과 마지막 날. 언제까지인지 정하지 않았으면 마지막 날이 비어 있어요.
  no_calls_from date,
  no_calls_until date check (no_calls_until >= no_calls_from),
  created_at timestamptz not null default now(),
  unique (group_id, phone),
  unique (group_id, goes_by)
);

-- 두 사람의 순서는 뜻이 없어서, 늘 작은 쪽을 먼저 적어 한 줄만 있게 해요.
create table relationships (
  one uuid not null references people on delete cascade,
  other uuid not null references people on delete cascade,
  description text not null,
  primary key (one, other),
  check (one < other)
);
create index on relationships (other);

create table friends (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references groups on delete cascade,
  name text not null,
  gender text not null check (gender in ('woman', 'man')),
  -- 이 친구의 전화번호. 번호를 받기 전에는 비어 있어요.
  phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  voice_id text not null,
  card text not null,
  created_at timestamptz not null default now(),
  -- 그룹마다 여자 한 명과 남자 한 명이에요.
  unique (group_id, gender),
  unique (group_id, name)
);

create table calls (
  id uuid primary key default gen_random_uuid(),
  friend_id uuid not null references friends on delete cascade,
  person_id uuid not null references people on delete cascade,
  direction text not null check (direction in ('to person', 'to friend')),
  status text not null check (
    status in ('planned', 'ringing', 'talking', 'finished', 'missed', 'cancelled', 'failed')
  ),
  -- 호스트가 정한 전화할 때와 이유
  planned_for timestamptz,
  reason text not null default '',
  provider_call_id text unique,
  rang_at timestamptz,
  picked_up_at timestamptz,
  ended_at timestamptz,
  ended_because text,
  -- 통화 중인 서버가 몇 초마다 새로 적어요. 멈춰 있으면 서버가 갑자기 꺼진 거예요.
  alive_at timestamptz not null default now(),
  -- 친구 모델에 실제로 준 글. 친구가 이상하게 굴면 여기부터 봐요.
  briefing text,
  transcript jsonb,
  -- 통화가 끝난 뒤 되짚어 본 것. 호스트가 피드백할 때 봐요. 비어 있으면 아직 되짚지 않았어요.
  review jsonb,
  -- 호스트가 사용자에게 해 준 피드백. 비어 있으면 아직 하지 않았어요.
  feedback text,
  created_at timestamptz not null default now()
);
create index on calls (person_id, rang_at desc);
create index on calls (friend_id, rang_at desc);
create index on calls (planned_for) where status = 'planned';
-- 친구 한 명은 한 번에 한 통만, 사용자 한 명도 한 번에 한 통만 할 수 있어요.
create unique index on calls (friend_id) where status in ('ringing', 'talking');
create unique index on calls (person_id) where status in ('ringing', 'talking');
