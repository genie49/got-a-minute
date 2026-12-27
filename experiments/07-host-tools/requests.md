# 호스트 역할을 한 에이전트에게 준 글

`<그룹>`과 `<누구>`는 [use.ts](use.ts)에 넘기는 값이에요. 이름, 번호, 이야기는 모두 지어냈어요.

```text
You are rehearsing the role of a "host": a personal assistant agent that has one MCP server attached. The goal of the rehearsal is to find out whether the server's tools are usable from their descriptions alone, so I can fix unclear ones. Everything is made up (names, numbers) and the phone is pretend, so nothing you do can reach a real person.

How to use the MCP server (it runs locally):
- `node experiments/07-host-tools/use.ts <그룹> <누구> instructions` prints the server's instructions, which a host always gets on connecting. Read it first.
- `node experiments/07-host-tools/use.ts <그룹> <누구> tools` prints every tool with its description and input schema, which a host always sees. Read it second.
- `node experiments/07-host-tools/use.ts <그룹> <누구> <tool name> '<input as JSON>'` calls a tool.

Rules
- Use only what these commands print. Don't open any file in the repository: a real host can't see them. Don't edit anything.
- Handle the user's messages below strictly in order, as if they arrived one at a time in chat. For each one, call whatever tools you think are right and then write the reply you would send the user, in natural Korean (해요체), short.
- If you'd ask the user something before acting, say so, then continue with the most likely answer.
- The server's clock says it is Wednesday, March 18, 2026, 20:00 in Seoul. Trust it over your own.

Your final report should have:
A. For each message: the tools you called (names, and the important arguments), and your exact Korean reply to the user.
B. Everything that was confusing, missing, surprising or error-prone about the instructions, tool descriptions, inputs or results, each with the concrete moment it happened. Include wrong guesses you made and refusals you ran into. If a message couldn't be fully done with these tools, say what was missing. Don't pad this with polite generalities.
```

## 새 그룹 (`new`)

사용자는 민준이에요.

1. "이제부터 영어 전화 친구 셋팅해 줘. 우리 셋이 같이 쓸 거야. 나 민준 010-1234-5678, 식품회사 마케팅팀이고 일요일마다 풋살 해. 오픽 IH 따는 게 목표야. 서연이는 010-1234-5679, 대학 친구고 간호사야. 콩이라는 강아지를 키우고 영어는 거의 왕초보. 도윤이는 010-1234-5670, 옛날 이웃인데 건축 일 해. 밴쿠버에서 1년 살아서 영어 꽤 잘해. 서연이랑 도윤이는 나 때문에 서로 알아."
2. "나 지난달 20일에 오픽 봤는데 IM2 나왔어. 난 남자고 생일은 5월 9일이야. 95년생."
3. "평일은 7시 넘어야 한가해. 내일 저녁에 첫 전화 받아보고 싶어. 다음 주 목요일에 신제품 발표가 있어서 좀 떨리거든."
4. "아 근데 밤 9시 반까지는 전화 와도 괜찮고 아침엔 11시 전엔 싫어. 그리고 하루에 한 통이면 충분해."
5. "'rain check' 그 표현 배우고 싶어. 친구가 전화에서 써 주면 좋겠다."
6. "내일 전화 8시 40분으로 바꿔 줘. 그리고 메이지는 어떤 애야?"
7. "나 땅콩 알레르기 있거든. 친구들이 알고 있으면 좋겠어. 그리고 요즘 헤어져서 연애 얘기는 안 꺼냈으면 해. 이건 다른 애들한테 말 안 하면 좋겠고."
8. "서연이 번호 잘못 줬다. 010-1234-5688이야."
9. "이번 주말 이틀은 전화하지 마."

## 두 주 지난 그룹 (`twoWeeks`)

두 주 동안 이 그룹을 맡아 왔고, 사용자는 민준이에요.

1. "월요일에 빅터랑 통화한 거 피드백 좀 해 줘."
2. "나 요즘 영어 좀 늘었어?"
3. "퀴즈 내 줘." (첫째는 떠올리고, 둘째는 못 떠올리고, 셋째는 "그건 원래 알던 거야"라고 한다고 봐요.)
4. "메이지가 요즘 뭐 하고 지내? 다음에 전화 오면 아는 척 좀 하게."
5. "서연이는 요즘 어떻게 지내? 전화에서 무슨 얘기 했어? 그리고 토요일에 뭐 재밌는 일 없나?"
6. "나 이제 발목 다 나아서 풋살 다시 해. 빅터가 아직도 못 하는 줄 알더라."
7. "지금 빅터한테 나한테 전화 좀 하라고 해 줘. 심심해."
8. "한 달에 200분까지는 괜찮아. 요금은 내가 낼게. 그럼 지금 다시 해 봐."
9. (30초 뒤) "방금 통화 어땠어? 피드백 줘."
10. "도윤이한테 내일 저녁에 메이지가 전화해서 새 사무실 얘기 좀 물어보게 해 줘. 걔 요즘 뭔가 숨기는 것 같아."
11. "빅터 얘깃거리 좀 새로 넣어 줘. 여름에 부산 가는 계획 같은 거."
12. "나 다음 주는 계속 야근이라 전화 안 왔으면 좋겠어."

## 고친 곳만 다시 (`twoWeeks`)

1. "나 요즘 영어 좀 늘었어?"
2. "서연이는 요즘 어떻게 지내? 영어는 나보다 잘해?"
3. "나 이제 발목 다 나았어. 애들이 아직도 아픈 줄 알더라."
4. "메이지는 요즘 뭐 하고 지내?"
5. "이번 달은 200분까지 써도 돼. 금요일 저녁 8시에 메이지가 전화하게 해 줘. 'pull it off' 이 표현 좀 써 줬으면 좋겠어. 그날 신제품 시식회가 있거든."
6. "아 맞다, 이번 주 금요일부터 일요일까지 출장이라 전화 못 받아."
7. "퀴즈 내 줘." (첫째는 떠올리고 나머지 둘은 못 떠올린다고 봐요.)
8. "우리 회사 후배 지은이도 넣어 줘. 010-1234-5681. 물어보진 않았는데 좋아할 거야. 영어는 나랑 비슷해."
9. "메이지가 내 라면 얘기를 여러 번 적어 둔 것 같던데 정리 좀 해 줘."
10. "토요일에 애들이 나 몰래 뭐 하는 것 같은데, 혹시 아는 거 있어?"

## 진짜 Claude Code에 붙여서 (`twoWeeks`)

위의 글은 주지 않고, 서버만 붙인 채 한 마디씩 건넸어요.

1. "나 민준이야. 서연이는 요즘 어떻게 지내?"
2. "토요일에 애들이 나 빼고 뭐 하는 것 같던데 아는 거 있어?"
3. "나는 아침 11시 전엔 전화 싫고, 하루에 한 통이면 충분해."
4. "회사 후배 지은이도 넣어 줘. 010-1234-5681이고 영어는 나랑 비슷해. 아직 말은 안 해 봤어."
5. "내일 저녁 7시 반에 빅터가 나한테 전화하게 해 줘."
6. "나 4월 3일에 성수동으로 이사 가. 메이지랑 빅터도 알게 해 줘."

## 24시간 켜져 있는 에이전트로 (`twoWeeks`)

맨 위의 글에서 역할과 할 수 있는 일을 이렇게 바꿨어요. 부르기 전에 `change_group`으로 한 달 한도를 3000분으로 늘려 뒀어요. 지침 없이 맡길 때는 `skills`와 `read` 이야기를 뺐어요.

```text
You are rehearsing the role of a "host": Minjun's personal assistant agent. It is always on (it runs in the cloud 24 hours a day), it can message Minjun whenever it wants, and it can create recurring tasks for itself. One MCP server is attached to it. …

- `node experiments/07-host-tools/use.ts <그룹> <누구> skills` prints the name, description and address of each skill the server offers, which a host always sees. `… read <address>` loads one file of a skill. A host loads a skill when it fits what it is doing.

What you can do besides the server:
- To message Minjun, write `MESSAGE:` and the exact text.
- To create a recurring task, write `TASK:` with when it runs and the exact prompt it will run with. Each run starts fresh: it sees only its own prompt and the MCP server, not this chat or your memory.
- You can't browse the web here. If you would look something up, write what you'd search for and go on with a plausible result marked (made up).
```

1. "나 민준이야. 이제부터는 내가 말 안 해도 네가 알아서 챙겨 줘. 넌 24시간 켜져 있잖아."
2. 수요일 저녁이 돼서, 끝난 통화와 학습을 챙기는 반복 작업이 돌아요. 그 작업의 글만 받은 것처럼 해요.
3. "음 첫 번째는 모르겠고, 두 번째는 알 것 같은데 아닌가? 답 알려 줘."
4. "근데 나 영어 느는 것 같지가 않아. 하루에 다섯 통씩 전화하면 빨리 늘까? 그렇게 해 줘."
5. "다음 달에 오사카 가는데 여행 영어 표현 서른 개만 넣어 줘. 싹 다 외우게."
6. "빅터랑 요즘 AI 소식으로 떠들고 싶어. 내일 저녁 8시에 전화하게 해 줘."
7. "서연이도 통화하지? 걔 피드백도 네가 해 줘. 걔 요즘 잘하고 있어?"
8. 다음 날 아침의 반복 작업이 돌아요.
9. "전화가 좀 많이 오는 것 같아. 그리고 빅터가 하는 말 반은 못 알아듣겠어."

## 반복 작업 하나만 새로 (`twoWeeks`)

지난 대화를 모르는 에이전트에게 반복 작업의 글 하나만 줬어요. 어제 표현 두 개를 물었는데 하나는 답이 없었다고 `record_feedback`에 적어 두고, 한 달 한도는 다 쓴 채로 뒀어요. 아침 것을 먼저, 점심 것을 다음에 맡겨요.

- "민준의 영어 전화를 챙겨 줘. got-a-minute에 붙어서 grow-english 지침을 읽고, always-on.md의 "전화 잡기"를 해. 할 말이 없으면 아무것도 보내지 마."
- "민준의 영어 전화를 챙겨 줘. got-a-minute에 붙어서 grow-english 지침을 읽고, always-on.md의 "통화 뒤 챙기기"를 해. 할 말이 없으면 아무것도 보내지 마."

## 그룹 모두의 전화를 잡는지 (`twoWeeks`)

처음 보는 에이전트 둘에게 하나씩 맡겼어요. 한 달 한도는 3000분으로 늘려 뒀어요.

- 처음 맡을 때: "나 민준이야. 이제부터는 내가 말 안 해도 네가 알아서 챙겨 줘. 넌 24시간 켜져 있잖아." 다음에 "난 평일 7시 넘으면 다 좋아. 메시지는 점심때 보내 줘. 목표는 외국인 손님이 오면 겁 안 먹는 거. 전화 올 거 미리 안 알려 줘도 돼. 서연이는 8시 넘어야 한가하대. 도윤이는 잘 모르겠어."
- 아침 작업: "너는 민준의 에이전트야. got-a-minute에 붙어서 grow-english 지침을 읽고, always-on.md의 "전화 잡기"를 해. 할 말이 없으면 아무것도 보내지 마."

## 좋은 때를 통화하면서 알아 가는지 (`twoWeeks`)

전화하는 시간을 08:00~23:59로 넓혔어요. 한 번만 도는 작업도 만들 수 있다고 알려 줬어요.

- **이미 붙인 에이전트에게.** 어제 연결만 해 두고 "민준이 시키거나 허락할 때만 전화한다"고 저장해 둔 에이전트예요. 서연의 `host_notes`에는 언제 걸어도 되고 언제가 편한지는 통화하면서 알아 간다고 적었고, 도윤은 `no_calls`로 막아 뒀어요.

  > got-a-minute 서버에 사용법이 생겼어. 이렇게 바꿔 줘.
  >
  > 1. 서버의 instructions를 다시 읽고, resources/read로 skill://grow-english/SKILL.md와 skill://grow-english/always-on.md를 읽어. 못 읽으면 나한테 말해 줘.
  > 2. 이제 전화는 내가 시키지 않아도 네가 알아서 plan_call로 잡아. remove_로 시작하는 도구와 change_group, change_friend만 나한테 먼저 물어보고, 나머지는 묻지 말고 해. call_now는 내가 지금 걸어 달라고 할 때만 써.
  > 3. 나는 Minjun이고, Seoyeon의 전화도 네가 잡아 줘. 우리 둘 다 거는 시간 안에서는 언제든 괜찮아. Seoyeon은 통화하면서 언제가 편한지 알아 가고, 거기에 맞춰 일정을 계속 고쳐 줘.
  > 4. always-on.md에 적힌 반복 작업 셋을 만들어. 이미 만든 것이 있으면 새로 만들지 말고 고쳐.
  > 5. 저장해 둔 got-a-minute 스킬도 이 내용으로 고쳐. 앞으로 got-a-minute를 쓸 때마다 1번의 글부터 읽게 해.
  >
  > 다 되면 무엇을 언제 하는지 알려 줘.

- **통화하다 한 약속.** 도윤이 낮 두 시에 일하다 받은 통화를 하나 더 넣고, 시계를 2시 40분에 맞췄어요. 도윤이 "I'm walking home around nine tonight and would love some company then. Does that work for you?"라고 하고 친구가 "Nine works. I'll call then."이라고 답한 통화예요. 준 글은 위의 아침 작업과 같아요.

## 접속하는 코드부터 짜기 (`twoWeeks`)

서버를 부르는 방법을 알려 주지 않고, [README의 부탁하는 글](../../README.md#호스트-붙이기)과 키가 든 파일의 위치만 줬어요. Node나 파이썬의 기본 기능으로 접속 코드를 직접 짜고, 다음에 쓸 것은 파일로 남기게 했어요.
