# 0003. 듣기와 말하기는 ElevenLabs로

2026-12-25

## 무엇을

- 친구는 듣기(STT), 답 만들기(LLM), 말하기(TTS)를 이어 붙여 만들어요. 음성을 받아 음성으로 바로 답하는 라이브 모델은 쓰지 않아요.
- 듣기와 말하기는 둘 다 [ElevenLabs](https://elevenlabs.io)에 맡겨요. 듣기는 Scribe v3 Live, 말하기는 Eleven v4 Turbo예요. LLM은 [0006](0006-language-model.md)에서 정했어요.
- 친구는 20대 여자 한 명과 20대 남자 한 명이고, 둘 다 원어민 영어로 말해요. 이름과 목소리는 [0004](0004-friend-voices.md)에서 정했어요.
- 통화 음성과 글은 ElevenLabs에 기본으로 남아요. 통화가 끝난 뒤 간단히 지울 수 있으면 지우고, 복잡하면 그대로 둬요.

## 왜

- 서비스가 하나면 계정, 키, 요금을 한곳에서 관리할 수 있어요.
- 말하기는 공개 비교에서 앞쪽이에요. 2026년 12월 기준으로 v4 Turbo는 [사람이 듣고 매긴 순위](https://artificialanalysis.ai/text-to-speech/leaderboard)에서 4위였어요.
- 듣기는 가장 정확하지는 않아도 중간보다 앞이에요. Scribe v3 Live는 [억양이 있는 영어](https://benchmarks.coval.ai/datasets/stt-wildasr-accent)에서 단어를 3.0%, [전화 음질](https://benchmarks.coval.ai/datasets/stt-wildasr-phonecodec)에서 2.6% 틀리게 들어서, 36개 가운데 15위와 14위였어요.
- 둘 다 전화 음성 형식(μ-law 8kHz)을 그대로 주고받을 수 있어서 변환이 필요 없어요.
- 하루 10분 통화하고 그 절반을 친구가 말하면, 두 모델에 한 달 6~7달러쯤 들 것으로 추정해요.
- [저장을 아예 끄는 건 기업용 계약에서만 돼요](https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode). 삭제 API는 있지만 실시간 통화 기록까지 지워지는지는 아직 확인하지 않았어요.

## 버린 대안

- **AssemblyAI로 듣기:** 억양이 있는 영어(2.0%)와 전화 음질(1.3%)에서 더 정확하지만 서비스가 하나 늘어요. 친구가 사용자의 말을 자주 잘못 들으면 다시 봐요.
- **Soniox로 듣고 말하기:** 여기도 서비스 하나로 되고 듣기는 더 싸지만, 억양이 있는 영어를 5.5% 틀리게 들었고 목소리 순위는 28위였어요.
- **Cartesia나 Inworld로 말하기:** 목소리 순위가 각각 10위와 13위였고, 듣기와 서비스가 갈려요.

## 목소리를 고를 때 조심할 것

ElevenLabs의 [기본 목소리는 2026년 12월 31일에 없어져요](https://elevenlabs.io/docs/overview/capabilities/voices). 보관함에 공유된 목소리는 [주인이 내리면 못 쓰게 돼요](https://elevenlabs.io/docs/help-center/product/voices/voice-library/what-is-a-notice-period). 친구의 목소리가 갑자기 바뀌지 않도록, 계속 남는다고 안내하는 Infinity 목소리(∞ 표시)부터 찾아봐요.

## 정한 사람과 확신도

| 내용 | 정한 사람 | 확신도 |
| --- | --- | --- |
| 라이브 모델 대신 STT, LLM, TTS를 이어 붙이기 | 사용자 | 높음 |
| 듣기와 말하기를 ElevenLabs 하나로 쓰기 | 사용자 | 보통. 공개 비교만 봤고 실제 통화로는 시험하지 않았어요 |
| 20대 여자 한 명과 남자 한 명, 원어민 영어 | 사용자 | 높음 |
| 통화 뒤에 지우되, 복잡하면 남겨 두기 | 사용자 | 높음 |
| Infinity 목소리부터 찾아보기 | 에이전트 | 보통 |
