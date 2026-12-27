# 0018. PostgreSQL을 Supabase 무료 요금제에 두기

2026-12-27

[0009](0009-postgres-on-railway.md)에서 나중으로 미룬 "PostgreSQL을 어디에 둘지"를 정했어요.

## 무엇을

- 서버는 Railway에, PostgreSQL은 Supabase 무료 요금제에 둬요.
- 둘 다 싱가포르에 둬요.
- Supabase에서는 PostgreSQL만 써요. 로그인, 파일 저장, 공개 API(Data API)는 쓰지 않아요.
- 연결은 Session pooler로 해요.

## 왜

- 무료 요금제는 [500MB까지 저장해요](https://supabase.com/pricing). 첫 통화까지 담은 지금 데이터베이스는 9MB예요.
- Railway에는 [서울이 없고 아시아는 싱가포르뿐이에요](https://docs.railway.com/reference/regions). 데이터베이스와 이야기하는 것은 서버뿐이라, 사용자보다 서버에 가까운 곳에 둬요.
- 무료 요금제의 직접 연결은 IPv6로만 돼요. Session pooler는 [IPv4로 되고 기능도 빠지지 않아요](https://supabase.com/docs/guides/database/connecting-to-postgres).

## 감수하는 것

- 자동 백업이 없어요. 기억과 통화 기록을 잃으면 되돌릴 수 없어서, 필요하면 따로 받아 둬야 해요.
- 일주일 동안 거의 쓰지 않으면 [프로젝트가 멈춰요](https://supabase.com/docs/guides/platform/free-project-pausing). 서버가 15초마다 예약한 전화를 확인해서 켜져 있는 동안에는 멈추지 않을 것으로 보지만, 서버를 오래 꺼 두면 멈출 수 있어요.

## 버린 대안

- **Railway의 PostgreSQL:** 서버 바로 옆이지만 쓰는 만큼 돈이 들어요.
- **Supabase 서울:** 사용자와는 가깝지만 서버와 멀어서, 통화를 준비하며 여러 번 물어볼 때마다 늦어져요.

## 정한 사람과 확신도

| 내용 | 정한 사람 | 확신도 |
| --- | --- | --- |
| Railway와 Supabase 무료 요금제 | 사용자 | 높음 |
| 싱가포르 | 에이전트 | 보통. 싱가포르에서 건 통화가 얼마나 늦는지는 아직 재지 못했어요 |
| Session pooler, 공개 API 쓰지 않기 | 에이전트 | 높음 |
