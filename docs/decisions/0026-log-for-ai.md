# 0026. 공개 기록을 AI가 읽는 API로 내보내기

2026-12-28 · 비트코인에도 지문을 남기기로 한 것은 [0027](0027-bitcoin-timestamps.md)에 있어요.

## 무엇을

- [0025](0025-tamper-evident-log.md)의 웹페이지를 없애고, 사람마다 JSON 파일 하나를 [누구나 읽는 주소](https://github.com/genie49/english-log)로 내보내요. 키는 필요 없어요.
- 칸마다 무슨 뜻인지, 서명을 어떻게 확인하는지, 이 기록만으로 무엇을 알 수 없는지도 같은 파일에 적어요. AI에게 주소만 주면 읽고 확인할 수 있어요.
- 같은 그룹의 다른 사람도 좋다고 하면 똑같이 기록해요. 이름은 적지 않고 `a`와 `b`로만 나눠요.
- 파일 하나에 통화를 한 줄씩 더하고 전체에 서명해요. GitHub Actions는 이어 쓰기 전에 지금 파일의 서명부터 확인하고, 손으로 고친 파일이면 멈춰요.

## 왜

- 사용자가 웹페이지 대신, 나중에 AI가 API처럼 끌어가서 볼 수 있게 해 달라고 했어요. 다른 사람도 똑같이 해 달라고 했어요.
- 통화마다 따로 서명하면 확인할 때 통화 수만큼 GitHub에 물어봐야 해요. 로그인하지 않은 요청은 [한 시간에 60번까지](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)라서, 통화가 쌓이면 AI가 한 번에 확인하지 못해요.
- 확인하지 않고 이어 쓰면, 사용자가 고쳐 둔 파일에 GitHub가 새로 서명해 주게 돼요.

## 버린 대안

- **우리 서버의 API나 MCP 도구:** 사용자가 고칠 수 있는 서버라 증거가 되지 않고, 서버를 끄면 기록도 사라져요.
- **저장소의 파일을 `raw.githubusercontent.com`으로 읽게 하기:** 올리는 단계가 없어서 더 단순해요. 하지만 로그인하지 않은 요청에 [한도가 있어서](https://github.blog/changelog/2025-05-08-updated-rate-limits-for-unauthenticated-requests/) AI 서비스에서 막힐 수 있어요. GitHub Pages는 [한 달에 100GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)까지 읽을 수 있어요.

## 정한 사람과 확신도

| 내용 | 정한 사람 | 확신도 |
| --- | --- | --- |
| 웹페이지 대신 AI가 읽는 API로 내보내기 | 사용자 | 높음 |
| 다른 사람도 똑같이 기록하기 | 사용자 | 높음. 본인도 좋다고 했어요 |
| 한 사람에 파일 하나로 모으고, 이어 쓰기 전에 서명 확인하기 | 에이전트 | 보통. 실제 통화가 끝까지 지나가는 것은 첫 녹음 뒤에 확인해요 |
