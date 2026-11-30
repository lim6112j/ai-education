# Ontology-Grounded LLM for Children's Education

아이들의 **질문 능력을 향상**시키는 AI 교육 시스템을 위한 지식 그래프(온톨로지)
그라운딩 소크라테스식 AI 코치.

현재 **수학의 집합** 도메인으로 구현된 프로토타입이다.

> **v2 (모델 지식 우선):** 저작 사다리·금지 맵을 폐기하고, 개념 인덱스(YAML) +
> `target_answer` 1줄 + 전제 탐지 가드로 답변 금지를 유지한다. 설계:
> [`docs/superpowers/specs/2026-11-30-model-knowledge-first-design.md`](docs/superpowers/specs/2026-11-30-model-knowledge-first-design.md)

## 비전

AI가 정답을 알려주는 QA 튜터가 아니라, **스스로 질문을 던지며** 아이가 더 좋은
질문을 하는 방법을 배우고 고도화해 나가는 소크라테스식(Socratic) 질문 코치.

핵심 원칙:

1. **질문 그라운딩** — 질문의 주제·난이도는 개념 인덱스와 전역 분류체계에 근거한다.
   질문의 *내용*은 모델 지식에 맡긴다(질문의 환각은 싸고, 주장의 환각은 비싸다).
2. **답변 금지(No-Answer)** — AI는 목표 개념의 정답(`target_answer`)을 진술하지도
   전제로 깔지도 않는다. 프롬프트 지시가 아니라 아키텍처 수준의 불변식
   (결정적 서술 필터 → 판정 LLM → 범위 검사 → fail-closed 폴백)이다.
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
npm test                   # 61개 테스트
npm run eval               # 가드 스위트 (키가 있으면 생성 평가 병행)
npm run typecheck          # 엄격 타입체크 (src + tests + scripts)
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
data/
  curriculum/sets.yaml  개념 인덱스 — 개념 + 학년대 + 별칭 + target_answer 1줄
  taxonomy.yaml         전역 분류체계 — 질문 유형 5단 + 소크라테스 전략 6종
src/
  graph/
    types.ts        노드/엣지 스키마 타입
    store.ts        인메모리 프로퍼티 그래프 (학습자 상태 AT_LEVEL 포함)
    curriculum.ts   YAML 파싱·검증·그래프 적재
  retrieval/
    context.ts      개념 해석 + 턴 컨텍스트 조립
  generation/
    llm.ts          생성·판정 계약 (LlmClient)
    prompt.ts       생성·판정 프롬프트 + 정책 3줄
    mockLlm.ts      레벨별 템플릿 생성기 + LCS 판정 stub
    parse.ts        모델 출력 파서 (질문 추출 / 판정 JSON)
    openrouter.ts   OpenRouter 어댑터      anthropic.ts  Claude 어댑터
    client.ts       클라이언트 선택 (OpenRouter > Anthropic > Mock)
    proxyFetch.ts   프록시 CONNECT 터널 fetch
  validation/
    premiseGuard.ts 실천 18: 결정적 서술·전제 필터 + 판정 LLM + fail-closed
    scopeCheck.ts   질문 1개 + 개념 관련성
    childTarget.ts  아이의 목표 도달·이의 제기 탐지
    text.ts         정규화 + 최장 공통 부분 문자열
  session/
    classifier.ts   아이 발화 분류기(규칙 기반) + 구조화 로거
    engine.ts       한 턴 파이프라인 오케스트레이션
  cli.ts            데모 엔트리포인트
scripts/eval.ts     가드 스위트 + 생성 평가 리포트
tests/              61개 테스트 + 픽스처 30건
```

### 한 턴의 흐름

```
아이 발화
  → 0. 이의 제기 탐지: "틀린 것 같은데" → 판정 없이 검증 요구 (개념명이 없어 먼저 처리)
  → 1. 개념 해석 (최장 매칭) — 실패 시 확인 질문 1개 + unresolved 로그
  → 2. 아이 질문 분류 (규칙 기반 → 품질 단 1~5)
  → 3. 학습자 모델 갱신 (max) + 정체 감지 (실천 21)
  → 4. 목표 문장 도달 탐지 → 확인 대신 메타 질문
  → 5. 스캐폴딩 무브 로테이션 + 목표 단 결정 (학습자 단 +1, 정체 시 유지)
  → 6. 생성 (질문 문장 하나)
  → 7. 가드: 결정적 필터 → 판정 LLM 전제 검사 → 범위 검사
  → 8. 실패 시 재생성(최대 2회) → 템플릿 폴백(fail-closed) → 구조화 로깅
```

## 구현된 플레이북 실천

| 플레이북 단계 | 구현 |
|---|---|
| 1. 온톨로지 설계 (1~7) | `data/curriculum/*.yaml` — 개념·학년대·target_answer. 선수관계·오개념·사다리는 데이터에서 제거 |
| 2. 검색 (8~12) | `retrieval/context.ts` — 개념 해석 + 학습자 스코프 |
| 3. 질문 생성 (13~17) | `generation/*`, `session/engine.ts` |
| 4. 검증·가드레일 (18~21) | `validation/*` — 전제 탐지, 범위 검사, 도달·이의 탐지 |
| 5. 평가 (22~25) | 부분 — `npm run eval` 가드 스위트 + 픽스처 30건. 질문 수준 자동 채점은 미구현 |
| 6. 운영 (26~28) | 부분 — 구조화 로깅(`JsonLinesLogger`)만 구현 |

## 설계 결정

- **인메모리 프로퍼티 그래프**: 프로토타입 단계에서 서버 없이 동작. 저장소 경계는
  `InMemoryGraph`의 공개 메서드로, 나중에 Neo4j 등으로 교체 가능.
- **모델 지식 우선**: 질문의 내용은 모델이 만든다. 환각 비용의 비대칭(질문 < 주장)을
  이용해, 싼 쪽은 위임하고 비싼 쪽(주장)만 구조적으로 금지한다.
- **전제 탐지 가드**: 결정적 필터(서술 종결·인과 접속·정의 동사·다중 물음표·유도 질문)
  → 판정 LLM(`target_answer`와 같은 주장인가) → 범위 검사. 판정 불가 시 **fail-closed**
  템플릿 폴백 — degrade 는 품질만 떨어뜨리고 누출은 없다.
- **코치는 판정하지 않는다**: 아이가 AI의 오류를 지적해도, 스스로 정답에 도달해도
  "맞아/틀렸어"를 말하지 않는다. 검증·메타 질문만 낸다. 판정은 교사 리뷰의 몫.
- **`target_answer`는 정의가 아니다**: `empty-set`처럼 명제가 들어간다. "여기서
  아이가 도달해야 할 한 문장"을 고른다.
- **모델은 질문 문장만 만든다**: 단·분류 메타데이터는 엔진이 정한다. 단 제어는 런타임
  가드가 아니라 평가(`npm run eval`)가 측정한다.

## 다음 단계

1. 세션 층 — 온보딩(정체·학년), 진도, 교육과정 문서 RAG 학습목표, 브리핑, 종료 퀴즈
2. 질문 수준 자동 채점기 (지금은 `logs/eval-review.md`를 사람이 채점)
3. 아동 안전 필터 레이어 (실천 20) — 모델 지식을 신뢰하는 만큼 파일럿 전 필수
4. 파일럿 전 human-in-the-loop 게이트 (실천 28)

## 관련 문서

- 플레이북(v1, 동결): [`docs/ontology-grounded-llm-playbook.md`](docs/ontology-grounded-llm-playbook.md)
- v2 설계: [`docs/superpowers/specs/2026-11-30-model-knowledge-first-design.md`](docs/superpowers/specs/2026-11-30-model-knowledge-first-design.md)
- v2 계획: [`docs/superpowers/plans/2026-11-30-model-knowledge-first.md`](docs/superpowers/plans/2026-11-30-model-knowledge-first.md)
