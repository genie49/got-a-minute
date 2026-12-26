-- 통화에 자연스럽게 섞을 표현이에요. 그룹이 비어 있으면 모두가 함께 쓰는 기본 목록이고,
-- 사람이 적혀 있으면 그 사람이 통화에서 막혔던 말이에요.
create table expressions (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references groups on delete cascade,
  person_id uuid references people on delete cascade,
  say text not null,
  -- 이 표현을 말했는지 찾는 정규식이에요. 비어 있으면 say로 만들어 써요.
  pattern text,
  meaning text not null,
  use_when text not null default '',
  kind text not null,
  level int not null check (level between 1 and 4),
  tests text[] not null default '{}',
  example text not null default '',
  -- 기본 목록에서 빠졌거나 호스트가 뺀 표현이에요. 배운 기록이 남아 있어서 지우지 않아요.
  is_retired boolean not null default false,
  created_at timestamptz not null default now(),
  check (person_id is null or group_id is not null),
  unique nulls not distinct (group_id, person_id, say)
);
create index on expressions (person_id);

-- 표현을 듣거나 쓴 일을 하나도 지우지 않고 쌓아요. 일정을 계산하는 법이 바뀌면 여기서 다시 계산해요.
create table evidence (
  id bigint generated always as identity primary key,
  person_id uuid not null references people on delete cascade,
  expression_id uuid not null references expressions on delete cascade,
  call_id uuid references calls on delete set null,
  what text not null check (
    what in ('heard', 'missed', 'stuck', 'helped', 'used', 'misused', 'recalled', 'forgot', 'knew')
  ),
  quote text not null default '',
  at timestamptz not null default now()
);
create index on evidence (person_id, expression_id, at);
create index on evidence (call_id);

-- 스스로 써 본 표현을 다음에 언제 만나면 좋을지예요. 듣기만 한 표현은 줄이 없어요.
-- evidence를 순서대로 읽어서 나온 값이에요.
create table schedule (
  person_id uuid not null references people on delete cascade,
  expression_id uuid not null references expressions on delete cascade,
  stability float8 not null,
  difficulty float8 not null,
  reps int not null,
  lapses int not null,
  last_at timestamptz not null,
  due timestamptz not null,
  primary key (person_id, expression_id)
);
create index on schedule (person_id, due);

-- 그 통화에 섞기로 한 표현이에요. 호스트가 미리 정해 두지 않으면 통화 직전에 골라요.
create table woven (
  call_id uuid not null references calls on delete cascade,
  expression_id uuid not null references expressions on delete cascade,
  primary key (call_id, expression_id)
);

-- 말하기 수준을 짐작하게 해 주는 것들이에요. 지금 수준은 이것을 순서대로 읽어서 계산해요.
create table level_clues (
  id bigint generated always as identity primary key,
  person_id uuid not null references people on delete cascade,
  call_id uuid unique references calls on delete cascade,
  "from" text not null check ("from" in ('call', 'test', 'guess')),
  value float8 not null,
  -- 통화면 영어로 한 낱말 수
  words int,
  at timestamptz not null default now()
);
create index on level_clues (person_id, at);
