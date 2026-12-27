-- 친구가 이 사람에게 말하는 빠르기예요. 100이 목소리의 원래 빠르기예요. 영어를 배우는 사람에게는
-- 원래 빠르기가 벅차서 75에서 시작해요.
alter table people add column talk_speed int not null default 75 check (talk_speed between 60 and 120);
