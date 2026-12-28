-- 전화 사업자에게 이 사람과의 통화를 녹음해 달라고 할지예요. 목소리는 본인의 것이라 본인이 좋다고 할 때까지
-- 꺼 둬요.
alter table people add column is_recorded boolean not null default false;
