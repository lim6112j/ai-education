# Ontology-Grounded LLM for Children's Education

아이들의 **질문 능력을 향상**시키는 AI 교육 시스템을 위한 지식 그래프(온톨로지)
그라운딩 소크라테스식 AI 코치.

현재 **수학의 집합** 도메인으로 구현된 프로토타입이다.

## 비전

AI가 정답을 알려주는 QA 튜터가 아니라, **스스로 질문을 던지며** 아이가 더 좋은
질문을 하는 방법을 배우고 고도화해 나가는 소크라테스식(Socratic) 질문 코치.

핵심 원칙:

1. **사실적 그라운딩** — AI가 던지는 모든 질문은 커리큘럼 지식 그래프에 근거한다.
2. **답변 금지(No-Answer)** — AI는 목표 개념의 정답을 직접 알려주지 않는다. 답변
   금지는 프롬프트 지시가 아니라 아키텍처 수준의 불변식(금지 맵 → 출력 제약 →
   누출 가드레일 → 준수율 지표의 4중 방어)이다.
3. **아동 적합 안전성** — 연령대(학년)에 맞는 질문 난이도·표현과 아동 안전 필터.

## 상태

| 항목 | 상태 |
|---|---|
| 종합 플레이북 (`docs/ontology-grounded-llm-playbook.md`) | ✅ 완료 |
| 프로토타입 구현 (수학/집합) | ✅ 완료 — 검증·테스트 통과 |
| 운영 배포 | ⬜ 미착수 (human-in-the-loop 게이트 필요) |

## 빠른 시작

```bash
npm install
npm run demo -- --script   # 사전 정의 시나리오로 세션 실행
npm test                   # 22개 테스트
npm run typecheck          # 엄격 타입체크
```

대화형 실행: `npm run demo` 후 아이 발화 입력 (`quit` 종료).

### 실제 LLM 사용

기본은 API 키 없이 동작하는 **결정적 Mock LLM**이다. 실제 모델을 쓰려면:

```bash
# OpenRouter (기본 모델: glm-5.3-flash)
OPENROUTER_API_KEY=... npm run demo

# Anthropic Claude
OPENROUTER_API_KEY= ANTHROPIC_API_KEY=... npm run demo
```

클라이언트 선택 우선순위: **OpenRouter > Anthropic > Mock**.
모델 오버라이드: `OPENROUTER_MODEL`, `ANTHROPIC_MODEL`.

> **프록시 환경 주의:** Node 22 의 내장 fetch(undici)는 `http_proxy`/`https_proxy`
> 환경변수를 지원하지 않아 직접 DNS 조회가 실패한다. 이 레포에는 CONNECT 터널로
> 프록시를 통과하는 fetch 대체 구현(`src/generation/proxyFetch.ts`)이 포함되어
> 있어 프록시 환경에서도 그대로 동작한다. 프록시가 없으면 전역 fetch 를 쓴다.

## 아키텍처

```
src/
  graph/
    types.ts        노드/엣지 스키마 타입
    store.ts        인메모리 프로퍼티 그래프 (Cypher 쿼리를 메서드로 대응)
    seed.ts         수학 '집합' 도메인 시드 데이터
  retrieval/
    subgraph.ts     실천 8~12: 서브그래프 검색, 학습자 우선 스코핑, 개념 해석
  generation/
    llm.ts          LlmClient 인터페이스 + GeneratedQuestion 계약
    prompt.ts       실천 13~16: 시스템/턴 프롬프트 빌더
    mockLlm.ts      결정적 Mock (사다리 예시 질문 선택)
    anthropic.ts    Claude 어댑터 + 출력 파서 + 클라이언트 팩토리
  validation/
    leakGuard.ts    실천 18: 답변 누출 가드레일 (LCS 기반 결정적 검사)
    faithfulness.ts 실천 19: 인용 노드 존재 + 사다리 단 제약 검증
  session/
    classifier.ts   아이 발화 분류기(규칙 기반) + 구조화 로거
    engine.ts       한 턴 파이프라인 오케스트레이션
  cli.ts            데모 엔트리포인트
tests/              22개 단위/E2E 테스트
```

### 한 턴의 흐름

```
아이 발화
  → 1. 개념 해석 (resolveConcept: 가장 긴 개념명 우선)
  → 2. 아이 질문 분류 (규칙 기반 → Bloom 단 + 오개념 탐지)
  → 3. 선수개념 체크: 미충족이면 선수개념으로 격하 (실천 17)
  → 4. 학습자 모델 갱신 + 정체 감지 (실천 21)
  → 5. 서브그래프 검색 (학습자 단 +1 이하로 바운딩)
  → 6. 스캐폴딩 무브 로테이션 + 질문 생성 (실천 13~16)
  → 7. 검증: 누출 가드레일 + 신빙성 (실천 18/19)
  → 8. 실패 시 재생성(최대 2회) → 폴백 → 구조화 로깅 (실천 12/26)
```

## 구현된 플레이북 실천

| 플레이북 단계 | 구현 |
|---|---|
| 1. 온톨로지 설계 (1~7) | `graph/seed.ts` — 개념·선수개념·학년대·오개념·질문 분류체계·사다리·답변 금지 맵 |
| 2. 서브그래프 검색 (8~12) | `retrieval/subgraph.ts` |
| 3. 질문 생성 (13~17) | `generation/*`, `session/engine.ts` |
| 4. 검증·가드레일 (18~21) | `validation/*`, `session/classifier.ts` |
| 5. 평가 (22~25) | ⬜ 미구현 — 로그 레코드에 필요한 필드는 이미 수집됨 |
| 6. 운영 (26~28) | 부분 — 구조화 로깅(`JsonLinesLogger`)만 구현 |

## 설계 결정

- **인메모리 프로퍼티 그래프**: 프로토타입 단계에서 서버 없이 동작. 저장소 경계는
  `InMemoryGraph`의 공개 메서드로, 나중에 Neo4j 등으로 교체 가능.
- **LCS 기반 누출 검사**: 개념명·별칭을 양쪽에서 제거한 뒤 최장 공통 부분문자열이
  6자 이상이면 누출로 판정. 개념명 언급만으로는 오탐하지 않는다
  ("공집합의 부분집합을 찾아볼까?" 는 통과, "집합이란 잘 정해진 모임이기 때문" 은 차단).
- **의미 검사(2단계) 미구현**: 의역·완곡한 누출은 판정 LLM 이 필요한데, 본
  프로토타입에서는 결정적 1차 필터만 구현했다. 플레이북 실천 18 참조.
- **규칙 기반 분류기**: 키워드 휴리스틱. LLM 분류기로 교체 가능한 인터페이스.
- **메타데이터는 LLM 이 채우지 않는다**: `glm-5.3-flash` 등 reasoning 모델은
  JSON 구조화 출력 계약을 지키지 못한다(키 하나만 채우고 내부 추론을 값에
  쏟아냄). 따라서 모델은 **질문 문장만** 생성하고, 분류·사다리 단·인용 노드는
  `completeGeneratedQuestion()` 이 그래프에서 결정적으로 채운다. 이 방식은
  신빙성 검증(실천 19)의 전제이기도 하다.

## 다음 단계

1. 5단계 평가 세트 구현 (그래프 기반 시나리오 + 질문 품질 지표)
2. 누출 의미 검사(판정 LLM) 추가
3. 아동 안전 필터 레이어 (실천 20)
4. 파일럿 전 human-in-the-loop 게이트 (실천 28)

## 관련 문서

- 플레이북: [`docs/ontology-grounded-llm-playbook.md`](docs/ontology-grounded-llm-playbook.md)
