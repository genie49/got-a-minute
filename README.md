# got-a-minute

가상 친구 두 명이 실제 전화로 말을 걸어와요. 틈틈이 수다를 떨다 보면 영어가 익숙해져요.

독립 앱이 아니라 Claude Code나 Muse 같은 에이전트에 붙는 MCP 서버예요. 이 문서에서는 그 에이전트를 **호스트**라고 불러요.

- **친구**는 [Emma](src/friends/emma.md)와 [Victor](src/friends/victor.md)예요. 저마다 전화번호와 성격, 날마다 이어지는 생활이 있고, 지난 통화를 기억해요. 한국어를 섞어 말해도 알아듣고 영어로 대답해요.
- **호스트**는 언제 왜 전화할지 정하고, 통화 뒤에 피드백하고, 배운 표현을 챙겨요.
- **그룹**은 함께 쓰는 사람들이에요. API 키 하나에 두 친구와 서로 친한 사용자 여러 명이 들어 있어요.

## 지키는 원칙

사용자가 정한 [요구사항](docs/requirements.md)에서 나왔어요.

1. **수업이 아니라 수다예요.** 친구는 가르치거나 고쳐 주지 않아요. 피드백은 통화가 끝난 뒤에 호스트가 글로 해요.
2. **듣기와 말하기가 먼저예요.** 오픽과 토익에 나오는 표현은 수다에 자연스럽게 섞기만 하고, 시험공부를 시키지 않아요.
3. **막혔던 말부터 다시 만나요.** 통화에서 못 한 말을 친구가 다음 통화에서 써요. 사용자마다 수준을 따로 짐작해서 말의 길이와 난이도도 맞춰요.
4. **친구마다 기억이 따로 있어요.** 사용자끼리의 안부는 전해 주지만, 비밀은 말해 준 사람과 있을 때만 꺼내요.
5. **호스트에게 권한을 넓게 줘요.** 전화, 학습, 그룹, 친구, 기억을 모두 보고 고칠 수 있어요. 요금과 밤잠이 걸린 한도만 코드가 지켜요.
6. **짐작하지 않고 실험해요.** 논문과 사용자가 먼저 만든 학습 도구를 근거로 삼고, 실패한 실험도 리포트로 남겨요.
7. **목소리는 본인이 좋다고 해야 녹음해요.** 그 전에는 통화를 글로만 남겨요.

## 통화 한 번이 지나가는 길

```mermaid
flowchart TD
  plan["호스트가 전화할 때와 이유를 정해요"] --> ready
  dial["사용자가 친구 번호로 전화를 걸어요"] --> ready
  ready["친구가 통화를 준비해요<br>기억, 새로 생긴 일, 섞어 볼 표현, 말의 눈높이"] --> talk
  talk["전화로 수다를 떨어요"] --> review
  review["끝난 통화를 되짚어요<br>기억할 일, 막힌 말, 말하기 수준"] --> feedback
  feedback["호스트가 짧게 피드백하고<br>표현을 떠올려 보게 해요"] --> plan
```

## 시작하기

Node 22.18 이상, pnpm, PostgreSQL이 있어야 해요. [한국AI통신](https://koreaaitel.com)에서 친구마다 번호를 하나씩 받고, [ElevenLabs](https://elevenlabs.io)와 [OpenRouter](https://openrouter.ai)의 API 키도 준비해요.

```sh
pnpm install
cp .env.example .env            # 키를 채워요
docker run -d --name got-a-minute-db -p 5432:5432 -e POSTGRES_PASSWORD=example postgres:17
pnpm admin new-group 우리끼리   # 그룹과 두 친구를 만들고 API 키를 보여 줘요
pnpm start
```

## 호스트 붙이기

서버는 도구와 함께 [영어를 늘려 가는 지침](src/host/skills/grow-english/SKILL.md)도 [MCP 스킬로](docs/decisions/0023-guide-as-mcp-skill.md) 건네줘요. 전화를 얼마나 자주 할지, 통화 뒤에 무엇을 묻고 알려 줄지, "느는 것 같지 않아"라는 말에 어떻게 답할지가 들어 있어요.

**Claude Code**에는 보여 준 API 키로 이렇게 붙여요. 2.1.331부터는 지침이 `/got-a-minute:grow-english` 스킬로 보여요.

```sh
claude mcp add --transport http got-a-minute http://localhost:3000/mcp \
  --header "Authorization: Bearer <그룹의 API 키>"
```

그다음부터는 호스트에게 말로 하면 돼요.

> Emma 번호는 …이고 Victor 번호는 …이야. 나는 서연이고 내 번호는 010-1234-5678이야. 평일은 7시 넘어서 한가하고, 3월에 오픽 IH를 따고 싶어. 오늘 저녁에 전화 한 통 걸어 줘.

**Muse처럼 24시간 켜져 있는 에이전트**에 붙이면, 말을 걸지 않아도 전화를 잡고 통화 뒤를 챙겨요. [어떤 일을 되풀이해서 할지](src/host/skills/grow-english/always-on.md)도 지침에 있어요. 서버를 [인터넷에 올린](#railway와-supabase에-올리기) 다음 채팅에 이렇게 부탁해요.

```
커스텀 커넥터를 하나 만들어 줘.
- 이름: got-a-minute
- 방식: Streamable HTTP로 붙는 원격 MCP 서버
- 주소: https://<배포한 주소>/mcp
- 인증: Authorization: Bearer 토큰. 토큰은 보안 입력창에 넣을게. 채팅에는 적지 않을 거야.

꼭 지켜 줘.
- 연결은 get_overview만 불러서 확인해. call_now와 plan_call은 진짜 사람에게 전화를 걸고, remove_로 시작하는 도구는 되돌릴 수 없이 지워. 연결을 시험하려고 다른 도구를 부르지 마.
- 서버가 연결할 때 주는 instructions를 읽고, resources/read로 skill://grow-english/SKILL.md와 skill://grow-english/always-on.md를 읽어. 앞으로 이 커넥터를 쓸 때마다 이 글을 먼저 읽도록 적어 둬.
- 다 되면 always-on.md에 적힌 대로 나에게 물어볼 것을 묻고 반복 작업을 만들어. 그때부터는 내가 시키지 않아도 네가 알아서 plan_call로 전화를 잡아. remove_로 시작하는 도구와 change_group, change_friend만 나한테 먼저 물어보고, 나머지는 묻지 말고 해. call_now는 내가 지금 걸어 달라고 할 때만 써. 무엇을 언제 하는지 알려 줘.
```

- 키 하나로 그룹 모두의 통화를 볼 수 있어요. 채팅에 붙여 넣지 말고 보안 입력창에만 넣어요.
- 에이전트가 지침을 읽지 못한다고 하면 위의 두 글을 레포에서 복사해서 보내 줘요.
- 한번 예약한 전화는 호스트가 꺼져 있어도 서버가 걸어요.

## 호스트가 쓰는 도구

| 도구 | 하는 일 |
| --- | --- |
| `get_overview` | 사용자마다 요즘 어떤지, 예약한 전화, 피드백을 기다리는 통화를 한눈에 봐요 |
| **전화** | |
| `call_now` `plan_call` | 지금 걸거나, 때를 정해 걸게 해요 |
| `change_planned_call` `cancel_call` | 예약을 바꾸거나 취소하고, 하고 있는 통화를 끊어요 |
| `list_calls` `get_call` | 통화 목록과, 통화 하나에서 오간 말과 되짚은 것을 봐요 |
| `record_feedback` | 사용자에게 해 준 피드백을 남겨요 |
| **학습** | |
| `get_learning` | 말하기 수준, 통화마다 말한 양, 떠올려 보게 할 표현을 봐요 |
| `add_expressions` `remove_expression` | 통화에 섞을 표현을 넣고 빼요 |
| `record_practice` `record_level` | 표현을 떠올려 본 결과, 시험 등급이나 본인 짐작을 남겨요 |
| **그룹과 사용자** | |
| `get_group` `change_group` | 전화할 수 있는 시간대, 횟수, 시간 한도를 보고 바꿔요 |
| `add_person` `change_person` `remove_person` | 사용자를 넣고 고치고 빼요. 전화를 쉬게 하거나 친구가 말하는 빠르기도 바꿔요 |
| `set_relationship` | 사용자끼리 어떤 사이인지 적어요 |
| **친구** | |
| `get_friend` `change_friend` | 캐릭터 카드, 목소리, 번호를 보고 바꿔요 |
| `write_news` `remove_news` | 친구의 생활에 새 일을 적거나 지워요 |
| **기억** | |
| `list_memories` | 친구가 기억하는 일을 보고, 다른 사용자에게 전해도 되는 것만 골라 봐요 |
| `add_memory` `change_memory` `remove_memory` | 기억을 넣고 고치고 지워요 |

처음 한도는 오전 10시부터 밤 9시까지, 한 사람에게 하루 두 번, 한 통에 10분, 그룹이 한 달에 50분이에요. 50분은 [전화 요금제](docs/decisions/0002-phone-provider.md)에 든 시간이고, 넘으면 [분당 31원](https://koreaaitel.com/pricing)이에요. 더 쓰고 싶으면 호스트에게 바꿔 달라고 해요. 사용자가 거는 전화는 한도에 넣지 않아요.

그룹을 만들고, 키를 바꾸고, [통화를 녹음하는](docs/decisions/0024-recording-with-consent.md) 일만 도구가 아니라 서버에서 `pnpm admin`으로 해요.

## 는 것을 남에게 보여 주기

통화한 날과 낱말 수, 짐작한 수준을 [본인도 고칠 수 없게 남겨서](docs/decisions/0025-tamper-evident-log.md) 누구나 보게 할 수 있어요. 이 도구를 만든 사람의 기록은 [english-log](https://github.com/genie49/english-log)에 쌓이고, [AI에게 주소만 주면](docs/decisions/0026-log-for-ai.md) 읽고 확인할 수 있어요.

## Railway와 Supabase에 올리기

서버는 Railway에, PostgreSQL은 [Supabase 무료 요금제](docs/decisions/0018-supabase-free.md)에 둬요.

**Supabase**에서 싱가포르(`ap-southeast-1`)에 프로젝트를 만들고 Data API를 꺼요. Connect 창의 **Session pooler** 주소를 베껴서 뒤에 인증서 설정을 붙이면 `DATABASE_URL`이 돼요. 비밀번호에 기호가 있으면 URL에 맞게 바꿔 적어요.

```
postgresql://postgres.<프로젝트>:<비밀번호>@<풀러 주소>:5432/postgres?sslmode=verify-full&sslrootcert=src/database/supabase-ca.crt
```

**Railway**에는 이렇게 설정해요.

| 설정 | 값 | 까닭 |
| --- | --- | --- |
| Region | Southeast Asia (Singapore) | 데이터베이스와 가까워야 해요 |
| Start Command | `node src/main.ts` | 배포할 때 오는 종료 신호를 서버가 바로 받아야 해요 |
| Healthcheck Path | `/health` | 데이터베이스까지 닿는지 확인해요 |
| Replicas | 1 | 번호 하나에 서버 하나만 붙을 수 있어요 |
| Serverless | 끔 | 잠들면 걸려 오는 전화를 받지 못해요 |
| `RAILWAY_DEPLOYMENT_DRAINING_SECONDS` | `720` | 새로 배포해도 하던 통화를 끝까지 해요. 통화 시간을 늘리면 이 값도 늘려요 |
| `DATABASE_URL`과 API 키 | [.env.example](.env.example) 참고 | `PORT`는 Railway가 넣어 줘요 |

표는 서버가 켜질 때 스스로 만들어요. 그룹은 내 컴퓨터에서 `DATABASE_URL`만 배포한 데이터베이스로 바꿔 `pnpm admin new-group`으로 만들고, 호스트는 `https://<배포한 주소>/mcp`에 붙여요. 배포한 뒤에는 내 컴퓨터에서 같은 번호로 서버를 켜지 않아요. 번호를 서로 뺏어요.

## 폴더

| 폴더 | 맡은 일 |
| --- | --- |
| `src/host` | 호스트가 붙는 MCP 서버와 도구, 호스트에게 건네는 지침 |
| `src/calls` | 전화를 걸고 받기, 통화 전 준비, 통화 진행 |
| `src/conversation` | 통화에서 언제 말하고 언제 멈출지 |
| `src/friends` | 캐릭터 카드와 날마다 이어지는 생활 이야기 |
| `src/memory` | 친구의 기억 |
| `src/learning` | 표현 목록, 다시 만날 때, 말하기 수준 |
| `src/review` | 끝난 통화를 되짚기 |
| `src/group` | 그룹, 사용자, 친구, 서로의 관계 |
| `src/database` | PostgreSQL 연결과 표 |
| `src/koreaaitel` `src/elevenlabs` `src/openrouter` | 갈아 끼울 수 있는 전화, 음성, LLM |
| `experiments` | 실험을 다시 돌리는 코드 |

## 실험과 결정

| 물어본 것 | 알게 된 것 |
| --- | --- |
| [표현을 언제 다시 꺼낼까](docs/experiments/0001-when-to-repeat.md) | 통화한 날 글로 세 개만 떠올려 보게 해도 말할 수 있는 표현이 두 배 넘게 늘어요 (시뮬레이션) |
| [통화만 듣고 수준을 짐작할 수 있을까](docs/experiments/0002-speaking-level.md) | 한 통으로는 어려워요. 여러 통을 모으고 본인 짐작을 하나 더하면 크게 나아져요 |
| [기억은 무엇으로 만들까](docs/experiments/0003-memory-engine.md) | 오픈소스 엔진 넷과 겨뤄 보니, 한 줄씩 적어 두는 쪽이 뒤지지 않게 기억하고 비밀도 지켰어요 |
| [막힌 말을 모델이 제대로 찾을까](docs/experiments/0004-after-the-call.md) | 찾아요. 다만 정말 통화에 있던 말인지는 코드로 확인해야 해요 |
| [어떻게 해야 친구가 면접관처럼 굴지 않을까](docs/experiments/0005-friend-talk.md) | 말하기 직전에 한 줄로 알려 주니 묻는 일이 사람만큼 줄었어요 |
| [두 주를 이어서 통화하면 무엇이 무너질까](docs/experiments/0006-two-weeks.md) | 작은 잘못이 다음 통화로 번져서, 남기기 전에 코드로 한 번 더 확인하게 했어요 |
| [처음 보는 에이전트가 도구만으로 총괄할 수 있을까](docs/experiments/0007-host-tools.md) | 할 수 있어요. 영어를 늘리는 지침까지 주니 떠올려 보기를 먼저 시키고, 말하지 않아도 날마다 챙겼어요 |
| [통화한 글에서 표현을 제대로 찾을까](docs/experiments/0008-finding-expressions.md) | 처음에는 넷에 하나를 잘못 찾았어요. 규칙을 고치니 스물에 하나로 줄었어요 |
| [전화를 걸지 않고 통화 전체를 확인할 수 있을까](docs/experiments/0009-whole-call.md) | 할 수 있어요. 끊기고 늦어지는 장면까지 열둘을 45초에 지나가고, 일부러 낸 고장도 잡아내요 |

왜 이렇게 만들었는지와 버린 방법은 [결정 기록](docs/decisions)에 있어요.

## 고칠 때

`pnpm fix`로 포맷을 맞추고 `pnpm verify`를 통과시켜요. 통화가 지나가는 길을 고쳤으면 [통화 리허설](docs/experiments/0009-whole-call.md)도 돌려요. 전화를 걸지 않고 돈도 들지 않아요. 코드를 쓰는 원칙과 물어보고 해야 하는 일은 [AGENTS.md](AGENTS.md)에 있어요.
