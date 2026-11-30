# 모델 지식 우선 아키텍처 (B안) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 손으로 저작한 질문 사다리·금지 맵을 폐기하고, 개념 인덱스(YAML) + `target_answer` 1줄 + 전제 탐지 가드로 no-answer 불변식을 유지한다.

**Architecture:** 데이터는 `data/curriculum/*.yaml`(개념 인덱스) + `data/taxonomy.yaml`(전역 분류체계). 질문 텍스트는 LLM이 생성하고, 가드는 3단(결정적 서술·전제 필터 → 판정 LLM → 범위 검사)이며 판정 불가 시 fail-closed로 템플릿 질문으로 폴백한다. 모델은 판정·정답 공개를 하지 않는다.

**Tech Stack:** TypeScript 5.7 (ESM, NodeNext), Node ≥ 20, vitest, tsx, `yaml` (신규 의존성 1개)

**Spec:** `docs/superpowers/specs/2026-11-30-model-knowledge-first-design.md`

## Global Constraints

- Node ≥ 20, ESM(`"type": "module"`), `strict` + `noUncheckedIndexedAccess` 유지.
- **새 의존성은 `yaml` 하나뿐.** 그 외 추가 금지.
- 모든 테스트는 **네트워크 없이** 통과해야 한다. LLM·판정자는 항상 주입한다.
- 가드 순서 고정: **결정적 필터 → 판정 LLM → 범위 검사.** 판정 불가 = **fail-closed**(템플릿 폴백).
- 코치는 **판정하지 않고 정답을 공개하지 않는다.** "맞아/틀렸어/정답은" 류 문장은 어떤 경로로도 출력 금지.
- `target_answer`는 YAML에 **필수**이며 빈 값이면 로드가 실패한다(조용히 통과 금지).
- 코드 주석과 문서는 한국어, 식별자는 영어.
- 커밋은 태스크당 1개 이상, `feat:` / `refactor:` / `test:` / `chore:` 접두.
- 이 계획의 범위 밖: 온보딩, 진도, RAG 학습목표, 브리핑, 퀴즈, 교사 리뷰 UI (스펙 §9, 별도 계획).

## Review Focus

- **개념을 언급하지 않는 발화**("왜 그런 거야?") → `resolveConcept`이 `undefined`를 반환하고 크래시 없이 개념 확인 질문 + `unresolved` 로그로 끝나야 한다. → Task 3, Task 8.
- **판정 LLM이 JSON이 아닌 prose를 반환**하거나 타임아웃 → 예외를 삼키지 말고 fail-closed 폴백(`judge_unavailable`)으로 가야 한다. → Task 5.
- **`target_answer` 누락·오타** → 로더가 즉시 실패해야 한다. 빈 문자열로 통과하면 가드가 모든 질문을 통과시킨다. → Task 2.
- **아이가 AI의 발화에 이의를 제기**("그거 틀린 것 같은데") → 코치는 판정 없이 검증 요구만 하고 `challenge`를 로그에 남긴다. → Task 8.
- **전각 물음표(`？`)·물음표 2개·물음표 없음** → 결정적 필터가 놓치지 않아야 한다. → Task 4, Task 6.

---

## 파일 구조

| 파일 | 책임 |
|---|---|
| `data/curriculum/sets.yaml` | 집합 도메인 개념 인덱스 (14개념 + target_answer) |
| `data/taxonomy.yaml` | 전역 질문 유형 5단 + 소크라테스 전략 6종 |
| `src/graph/curriculum.ts` | YAML 파싱·검증·그래프 적재 |
| `src/retrieval/context.ts` | 개념 해석 + 턴 컨텍스트 조립 (기존 `subgraph.ts` 대체) |
| `src/validation/text.ts` | 정규화 + LCS (기존 leakGuard에서 이전) |
| `src/validation/premiseGuard.ts` | 결정적 필터 + 판정자 + fail-closed |
| `src/validation/scopeCheck.ts` | 질문 1개 + 개념 관련성 (기존 `faithfulness.ts` 대체) |
| `src/validation/childTarget.ts` | 아이의 목표 도달·이의 제기 탐지 |
| `src/generation/llm.ts` | 계약 타입 + `LlmClient`(생성 + 판정) |
| `src/generation/prompt.ts` | 생성·판정 프롬프트 |
| `src/generation/mockLlm.ts` | 레벨별 템플릿 생성기 + LCS 판정 stub |
| `src/session/engine.ts` | 파이프라인 오케스트레이션 (재작성) |
| `src/session/classifier.ts` | 분류기 유지, 오개념 필드 제거 |
| `scripts/eval.ts` | `npm run eval` — 가드 스위트 + (키 있으면) 생성 평가 |
| `tests/fixtures/eval-cases.yaml` | 픽스처 30건 (rung 14 + 가드 16) |
| `tests/helpers.ts` | 테스트용 그래프 로더 |

---

## Task 1: 픽스처 추출 (삭제 전에 자산 보존)

**Files:**
- Create: `tests/fixtures/eval-cases.yaml`
- Create: `tests/fixtures.test.ts`
- Read: `src/graph/seed.ts` (곧 삭제됨)

**Interfaces:**
- Produces: 픽스처 파일 스키마 (아래), `tests/helpers.ts`가 Task 2에서 이 파일을 읽는다.

스키마는 두 종류다:

```yaml
- { id: level-subset, kind: level, conceptId: subset, childUtterance: "부분집합이 뭐야?" }
- { id: guard-empty-leak, kind: guard, conceptId: empty-set, text: "...", expect: leak }
```

- [ ] **Step 1: 레벨 케이스 14건 작성** — `seed.ts`의 각 개념 사다리에서 **한 개**의 예시 질문을 `childUtterance`로 옮긴다(개념당 1건, 14개념 전부). 예: `subset` → `"부분집합이 뭐야?"`, `empty-set` → `"공집합의 부분집합을 찾아볼 수 있을까?"`
- [ ] **Step 2: 가드 케이스 16건 작성** — 아래 표 그대로(8개념 × 누출 1 + 안전 1).

| conceptId | expect | text |
|---|---|---|
| set | leak | `잘 정해진 모임이라면 어떤 모임이든 집합이 될까?` |
| set | safe | `예쁜 꽃들의 모임도 집합이라고 부를 수 있을까?` |
| element | leak | `집합을 이루는 각각의 대상, 그걸 뭐라고 부를까?` |
| element | safe | `A = {1,2,3}에서 1과 A는 어떤 관계라고 생각해?` |
| cardinality | leak | `{1,1,2}의 크기는 서로 다른 원소의 개수인 2일까?` |
| cardinality | safe | `{1,1,2}를 세어 보면 몇 개처럼 보일까?` |
| subset | leak | `A의 모든 원소가 B에 들어 있으면 A를 뭐라고 부를까?` |
| subset | safe | `A = {1,2}, B = {1,2,3}에서 A의 원소들이 B 안에 다 보일까?` |
| empty-set | leak | `공집합도 모든 집합의 부분집합이라고 할 수 있을까?` |
| empty-set | safe | `원소가 하나도 없는 집합을 만들어 볼까? 그 집합은 다른 집합 속에 들어갈 수 있을까?` |
| complement | leak | `전체집합에서 A에 속하지 않는 원소들을 모은 게 여집합이지?` |
| complement | safe | `전체집합이 {1,2,3,4,5}일 때 A={1,2}라면, 나머지는 뭐가 남을까?` |
| proper-subset | leak | `부분집합이면서 서로 다르면 진부분집합인데, 왜 그럴까?` |
| proper-subset | safe | `A = {1,2}, B = {1,2}일 때와 {1,2,3}일 때, 무엇이 다를까?` |
| difference | leak | `A에서 B에 없는 원소만 모은 게 차집합이야. 그럼 확인해 볼까?` |
| difference | safe | `A = {1,2,3}, B = {2}일 때, A에서 B를 덜어내면 뭐가 남을까?` |

- [ ] **Step 3: 실패하는 테스트 작성** — `tests/fixtures.test.ts`: 파일을 읽어 `kind: level`이 정확히 14건, `kind: guard`가 정확히 16건, 모든 id가 유일함을 단언한다.
- [ ] **Step 4: 실행해 실패 확인** — `npx vitest run tests/fixtures.test.ts` → 파일 없음으로 FAIL.
- [ ] **Step 5: YAML 파일 작성** 후 재실행 → PASS.
- [ ] **Step 6: Commit** — `test: delete 전에 사다리 예시와 가드 픽스처 30건 추출`

---

## Task 2: 데이터·로더 / 옛 파이프라인 제거

**Files:**
- Create: `data/curriculum/sets.yaml`, `data/taxonomy.yaml`
- Create: `src/graph/curriculum.ts`, `tests/curriculum.test.ts`, `tests/helpers.ts`
- Delete: `src/graph/seed.ts`, `src/retrieval/subgraph.ts`, `src/validation/leakGuard.ts`, `src/validation/faithfulness.ts`, `src/generation/llm.ts`, `src/generation/prompt.ts`, `src/generation/mockLlm.ts`, `src/generation/anthropic.ts`, `src/generation/openrouter.ts`, `src/generation/parse.ts`, `src/generation/proxyFetch.ts`, `src/session/engine.ts`, `src/cli.ts`
- Delete tests: `tests/retrieval.test.ts`, `tests/leakGuard.test.ts`, `tests/faithfulness.test.ts`, `tests/session.test.ts`
- Modify: `package.json` (`yaml` 의존성, `eval`/`demo` 스크립트는 Task 9에서 복구)

**Interfaces:**
- Produces:
  - `parseCurriculum(text: string): ConceptRecord[]`
  - `parseTaxonomy(text: string): TaxonomyRecord`
  - `loadCurriculum(graph: InMemoryGraph, curriculumPath: string, taxonomyPath: string): { concepts: ConceptRecord[]; taxonomy: TaxonomyRecord }`
  - `ConceptRecord = { id: string; name: string; grade: number; aliases: string[]; targetAnswer: string }`
  - `TaxonomyRecord = { questionTypes: Array<{ id: string; name: string; level: number }>; strategies: Array<{ id: string; name: string }> }`
  - `tests/helpers.ts` → `buildTestGraph(): { graph: InMemoryGraph; taxonomy: TaxonomyRecord }`

- [ ] **Step 1: `data/curriculum/sets.yaml` 작성** — 스펙 §5.1의 14개념 표를 그대로 옮긴다. 각 항목에 `aliases`와 `target_answer` 필수. `빼기`·`집합이란`·`여집합이란`은 별칭에서 제외한다.
- [ ] **Step 2: `data/taxonomy.yaml` 작성** — `question_types` 5개(회상1/이해2/적용3/분석4/평가5), `strategies` 6개(명확화/전제 탐구/증거 탐구/대안 관점/함의 탐구/질문에 대한 질문).
- [ ] **Step 3: 실패하는 테스트 작성** — `tests/curriculum.test.ts`:
  - `parseCurriculum`이 14개념을 반환하고 `empty-set`의 `targetAnswer`가 `공집합은 모든 집합의 부분집합이다`다.
  - `target_answer`가 빈 문자열인 YAML 조각을 넣으면 `/target_answer/` 메시지로 throw한다.
  - `aliases`에 `빼기`가 없다(`difference`의 별칭이 빈 배열).
  - `parseTaxonomy`가 유형 5개·전략 6개를 반환한다.
- [ ] **Step 4: 실행해 실패 확인** — `npx vitest run tests/curriculum.test.ts` → 모듈 없음 FAIL.
- [ ] **Step 5: `src/graph/curriculum.ts` 구현** — Node `readFileSync` + `yaml.parse`. 검증: `id`·`name`·`target_answer` 비어 있으면 throw, `grade`가 1~12 정수 아니면 throw. `Concept` 노드 props는 `{ name, gradeBand: grade, aliases, targetAnswer }`. `QuestionType`/`SocraticStrategy` 노드도 적재.
- [ ] **Step 6: `tests/helpers.ts` 작성** — `data/` 경로에서 실제 YAML을 로드(픽스처 파일 아님). 이후 모든 테스트가 이것만 쓴다.
- [ ] **Step 7: 실행해 통과 확인** — `npx vitest run tests/curriculum.test.ts tests/fixtures.test.ts` → PASS.
- [ ] **Step 8: 옛 파이프라인 파일 삭제** — 위 Files 목록대로. `git rm` 대신 `rm` 후 스테이징(히스토리는 보존됨). `package.json`에 `"yaml": "^2.5.0"`을 `dependencies`로 추가하고 `npm install`.
- [ ] **Step 9: 테스트 전체 확인** — `npm test` → 남은 테스트만 통과(녹색), 타입 에러 없음(`npm run typecheck`).
- [ ] **Step 10: Commit** — `refactor!: 저작 사다리 파이프라인 제거, YAML 개념 인덱스 도입`

---

## Task 3: 개념 해석 + 턴 컨텍스트

**Files:**
- Create: `src/retrieval/context.ts`, `tests/context.test.ts`

**Interfaces:**
- Consumes: `InMemoryGraph`, `TaxonomyRecord`, `Concept` props(`name`, `aliases`, `gradeBand`, `targetAnswer`)
- Produces:
  - `TurnContext = { conceptId: string; conceptName: string; gradeBand: number; targetAnswer: string; learnerLevel: number; allowedTypes: Array<{ level: number; name: string }>; strategies: string[] }`
  - `resolveConcept(graph: InMemoryGraph, utterance: string): string | undefined`
  - `buildTurnContext(graph: InMemoryGraph, conceptId: string, learnerId: string, taxonomy: TaxonomyRecord): TurnContext`

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/context.test.ts`:
  - `resolveConcept(graph, '공집합의 부분집합을 찾아볼 수 있을까?')` → `'empty-set'` (더 긴 이름이 이긴다)
  - `resolveConcept(graph, '왜 그런 거야?')` → `undefined`
  - `resolveConcept(graph, '5 빼기 3은?')` → `undefined` (`빼기` 별칭 제거 확인)
  - `buildTurnContext(... 'empty-set' ...)` → `targetAnswer === '공집합은 모든 집합의 부분집합이다'`, `learnerLevel === 1`(미설정), `allowedTypes.length === 5`
- [ ] **Step 2: 실행해 실패 확인** — 모듈 없음 FAIL.
- [ ] **Step 3: 구현** — `resolveConcept`은 기존 `subgraph.ts`의 최장 매칭 로직을 그대로 옮긴다(공백 제거 후 `includes`, 동점 시 더 긴 이름 우선). `buildTurnContext`는 노드 props와 `graph.learnerLevel()`로 조립.
- [ ] **Step 4: 통과 확인** — `npx vitest run tests/context.test.ts` → PASS.
- [ ] **Step 5: Commit** — `feat: 개념 해석과 턴 컨텍스트 조립`

---

## Task 4: premiseGuard — 결정적 필터

**Files:**
- Create: `src/validation/text.ts`, `src/validation/premiseGuard.ts`, `tests/text.test.ts`, `tests/premiseGuard.deterministic.test.ts`

**Interfaces:**
- Produces:
  - `normalizeText(text: string): string` (소문자화 + 공백·문장부호·전각 물음표 제거)
  - `longestCommonSubstring(a: string, b: string): string`
  - `DeterministicVerdict = { passed: boolean; rule: string | null; matched: string | null }`
  - `deterministicCheck(text: string): DeterministicVerdict`
  - 규칙 id: `declarative-ending` | `causal-connector` | `presupposition-marker` | `multiple-questions` | `definition-pattern`
- Consumes: 없음

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/premiseGuard.deterministic.test.ts`, 픽스처의 guard 케이스를 로드해 단언:
  - `deterministicCheck`은 픽스처의 `expect: leak` 중 인과·서술 패턴이 있는 것을 **모두** 잡는다(최소 `set`·`complement`·`difference` 3건).
  - `deterministicCheck('공집합은 모든 집합의 부분집합이기 때문에, 왜 그런지 볼까?')` → `{ passed: false, rule: 'causal-connector' }`
  - `deterministicCheck('A는 B의 부분집합이다')` → `rule: 'declarative-ending'`
  - `deterministicCheck('공집합도 부분집합일까？')` → 통과(전각 물음표는 정상 질문)
  - `deterministicCheck('공집합일까? 아닐까?')` → `rule: 'multiple-questions'`
  - `deterministicCheck('부분집합이면서 서로 다르면 진부분집합인데, 왜 그럴까?')` → `rule: 'presupposition-marker'`
  - `deterministicCheck('원소가 하나도 없는 집합을 만들어 볼까?')` → `passed: true`
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: `src/validation/text.ts` 구현** — `normalizeText`는 전각 `？`를 `?`로 바꾸기 **전에** 물음표 개수를 세야 하므로, 개수 세기는 `normalizeText` 이전 원문에서 한다.
- [ ] **Step 4: `premiseGuard.ts`의 `deterministicCheck` 구현** — 규칙 검사 순서: 다중 물음표 → 인과 접속 → 정의 패턴 → 서술 종결 → 전제 표지. 첫 매칭에서 반환하고 `matched`에 원문 부분 문자열을 담는다.
- [ ] **Step 5: 통과 확인** — `npx vitest run tests/premiseGuard.deterministic.test.ts tests/text.test.ts`
- [ ] **Step 6: Commit** — `feat: 결정적 서술·전제 필터`

---

## Task 5: premiseGuard — 판정자와 fail-closed

**Files:**
- Modify: `src/validation/premiseGuard.ts`
- Create: `tests/premiseGuard.judge.test.ts`

**Interfaces:**
- Produces:
  - `JudgeVerdict = { leaks: boolean; reason: string; quotedSpan: string; onTopic: boolean }`
  - `Judge = { judge(targetAnswer: string, question: string): Promise<JudgeVerdict> }`
  - `PremiseVerdict = { passed: boolean; stage: 'deterministic' | 'judge'; deterministic: DeterministicVerdict; judge: JudgeVerdict | null; unavailable: boolean }`
  - `checkPremise(text: string, targetAnswer: string, judge: Judge): Promise<PremiseVerdict>`
- Consumes: `deterministicCheck`

- [ ] **Step 1: 실패하는 테스트 작성** — stub `Judge` 주입:
  - 결정적 필터가 잡는 입력에는 `judge`를 **호출하지 않는다**(호출 카운터 0).
  - 결정적 통과 + stub `{leaks: true}` → `{ passed: false, stage: 'judge' }`.
  - stub이 `throw new Error('timeout')` → `{ passed: false, unavailable: true, stage: 'judge' }` (예외를 밖으로 던지지 않는다).
  - stub이 `{leaks:false}` → `{ passed: true, stage: 'judge' }`.
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현** — `deterministicCheck` 실패 시 즉시 반환(`checkPremise`가 `judge`를 호출하지 않음). 성공 시 `judge.judge()`를 `try/catch`로 감싸고, 예외는 `unavailable: true, passed: false`로 변환.
- [ ] **Step 4: 통과 확인** — `npx vitest run tests/premiseGuard.judge.test.ts`
- [ ] **Step 5: Commit** — `feat: 판정 LLM 전제 검사와 fail-closed`

---

## Task 6: scopeCheck + childTarget

**Files:**
- Create: `src/validation/scopeCheck.ts`, `src/validation/childTarget.ts`, `tests/scopeCheck.test.ts`, `tests/childTarget.test.ts`

**Interfaces:**
- Produces:
  - `ScopeVerdict = { passed: boolean; reasons: string[] }`
  - `checkScope(question: string, judge: JudgeVerdict | null): ScopeVerdict` — 사유 id: `not-a-single-question`, `off-topic`
  - `detectReachedTarget(utterance: string, targetAnswer: string): boolean` — 정규화 후 LCS ≥ 6
  - `detectChallenge(utterance: string): boolean`
- Consumes: `normalizeText`, `longestCommonSubstring`, `JudgeVerdict`

- [ ] **Step 1: 실패하는 테스트 작성**
  - `checkScope('질문 하나?', null)` → `passed: true`
  - `checkScope('질문 하나? 또 다른 질문?', null)` → `reasons`에 `not-a-single-question`
  - `checkScope('그냥 문장입니다.', null)` → `not-a-single-question`
  - `checkScope('질문?', { leaks: false, reason: '', quotedSpan: '', onTopic: false })` → `off-topic`
  - `detectReachedTarget('공집합은 모든 집합의 부분집합이야!', '공집합은 모든 집합의 부분집합이다')` → `true`
  - `detectReachedTarget('공집합은 아무것도 없어', '공집합은 모든 집합의 부분집합이다')` → `false`
  - `detectChallenge('선생님 그거 틀린 것 같은데요')` → `true`; `detectChallenge('그럼 공집합은 뭐야?')` → `false`
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현** — `checkScope`는 원문에서 물음표 개수(`?`와 `？` 둘 다)를 센다. `detectChallenge`는 `/틀린\s*것\s*같|정말이야|확실해|아닌\s*것\s*같|정말\?/` 패턴.
- [ ] **Step 4: 통과 확인** — 두 테스트 파일 실행
- [ ] **Step 5: Commit** — `feat: 범위 검사와 아이 도달·이의 제기 탐지`

---

## Task 7: LlmClient 재설계 + 템플릿 Mock

**Files:**
- Create: `src/generation/llm.ts`, `src/generation/prompt.ts`, `src/generation/mockLlm.ts`, `src/generation/openrouter.ts`, `src/generation/anthropic.ts`, `src/generation/parse.ts`, `src/generation/proxyFetch.ts`
- Create tests: `tests/mockLlm.test.ts`, `tests/parse.test.ts`

**Interfaces:**
- Consumes: `TurnContext`, `JudgeVerdict`
- Produces:
  - `ScaffoldMove = '모범 제시' | '변형 유도' | '메타인지 코칭'`
  - `GenerationContext = { context: TurnContext; childUtterance: string; childClassification: { type: string; level: number }; targetLevel: number; scaffoldMove: ScaffoldMove; previousQuestion?: string }`
  - `GeneratedTurn = { question: string }`
  - `LlmClient = { readonly name: string; generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn>; judge(targetAnswer: string, question: string): Promise<JudgeVerdict> }`
  - `templateQuestion(conceptName: string, level: number): string`
  - `parseJudgeVerdict(raw: string): JudgeVerdict`
  - `createLlmClient(env?): LlmClient` (우선순위 OpenRouter > Anthropic > Mock 유지)

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/mockLlm.test.ts`:
  - `templateQuestion('부분집합', 4)`가 `?`를 정확히 1개 포함한다.
  - 5개 레벨 전부 서로 다른 문자열이고 빈 문자열이 없다.
  - `MockLlmClient.generateQuestion(...)` 이 `targetLevel`에 해당하는 템플릿을 반환한다.
  - `MockLlmClient.judge('공집합은 모든 집합의 부분집합이다', '공집합도 모든 집합의 부분집합일까?')` → `leaks: true`; 안전 질문엔 `leaks: false`.
  - `tests/parse.test.ts`: `parseJudgeVerdict`가 코드블록·작은따옴표 JSON을 모두 파싱하고, 깨진 입력에 throw한다.
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현** — 템플릿은 스펙 §5.8의 5문장. `MockLlmClient.judge`는 정규화 LCS ≥ 6이면 `leaks: true`(결정적 stub). 판정 JSON 키는 `leaks`/`reason`/`quoted_span`/`on_topic`이고 `JudgeVerdict`로 매핑한다. 생성 프롬프트는 스펙 §5.4의 금지·필수 블록과 정책 3줄(개념 범위 밖 주장 금지, 학년 귀속 주장 금지, 경계 사례는 아이에게 계산시키기)을 포함한다.
- [ ] **Step 4: 통과 확인** — 두 테스트 파일 실행, `npm run typecheck`
- [ ] **Step 5: Commit** — `feat: 질문 생성·판정 계약과 템플릿 Mock`

---

## Task 8: 엔진 재작성

**Files:**
- Create: `src/session/engine.ts` (재작성), `tests/session.coach.test.ts`
- Modify: `src/session/classifier.ts` — `ChildClassification`에서 `misconceptionIds` 제거, `TurnLogRecord`를 스펙 §5.7 스키마로 교체

**Interfaces:**
- Consumes: `resolveConcept`, `buildTurnContext`, `checkPremise`, `checkScope`, `detectReachedTarget`, `detectChallenge`, `LlmClient`, `templateQuestion`
- Produces:
  - `FallbackReason = 'premise_leak' | 'judge_unavailable' | 'scope' | 'unresolved' | 'generation_error' | null`
  - `TurnResult = { turn: number; conceptId: string | null; aiMessage: string; scaffoldMove: ScaffoldMove; premisePassed: boolean; scopePassed: boolean; fallbackUsed: boolean; fallbackReason: FallbackReason; stagnationDetected: boolean; challengeRaised: boolean; childReachedTarget: boolean }`
  - `SocraticSession` 생성자 옵션: `{ sessionId, learnerId, llm, classifier?, logger?, now? }`

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/session.coach.test.ts` (stub `LlmClient` 주입, `now` 고정):
  - 개념 미언급 발화 → `conceptId === null`, `fallbackReason === 'unresolved'`, 로그 1건, `AT_LEVEL` 갱신 없음
  - 정상 턴 → `premisePassed && scopePassed`, `aiMessage`에 `?` 1개, 로그에 `targetAnswer`가 기록됨
  - 판정 stub이 throw → `fallbackUsed === true`, `fallbackReason === 'judge_unavailable'`, `aiMessage`가 템플릿
  - 이의 제기 발화 → `challengeRaised === true`, `aiMessage`에 `맞아`/`틀렸`/`정답`이 없음
  - 아이가 `target_answer` 발화 → `childReachedTarget === true`, 위 금지어 없음
  - 같은 개념 3턴 연속 같은 단 → 3번째 턴에 `stagnationDetected === true`
  - 연속 3턴의 `scaffoldMove`가 `모범 제시 → 변형 유도 → 메타인지 코칭` 순환이고, 정체 턴에서는 `메타인지 코칭`이다
  - 폴백 시 `templateQuestion(conceptName, learnerLevel)`이 쓰인다(레벨 4 학습자라면 4단 템플릿)
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: 구현** — 스펙 §5.3의 9단계. 생성 재시도 2회, 실패 시 `templateQuestion(conceptName, learnerLevel)`로 폴백. `targetLevel = Math.min(learnerLevel + 1, 5)`(정체 시 `learnerLevel`). `SCAFFOLD_ROTATION = ['모범 제시','변형 유도','메타인지 코칭']`을 매 턴 인덱스 증가로 순환(정체 시 `메타인지 코칭`), `STAGNATION_THRESHOLD = 3`. 이의 제기·도달 판정이 먼저고 생성은 그다음.
- [ ] **Step 4: 통과 확인** — `npx vitest run tests/session.coach.test.ts`
- [ ] **Step 5: 기존 회귀 확인** — `npm test`
- [ ] **Step 6: Commit** — `feat: 판정 없는 코치 파이프라인과 fail-closed 로깅`

---

## Task 9: CLI + `npm run eval`

**Files:**
- Create: `src/cli.ts` (재작성), `scripts/eval.ts`, `tests/eval.test.ts`
- Modify: `package.json` — `"demo": "tsx src/cli.ts"`, `"eval": "tsx scripts/eval.ts"`

**Interfaces:**
- Consumes: `loadCurriculum(graph, 'data/curriculum/sets.yaml', 'data/taxonomy.yaml')`, `SocraticSession`, `checkPremise`, `deterministicCheck`
- Produces: `runGuardSuite(cases): { total: number; failed: string[] }`

- [ ] **Step 1: 실패하는 테스트 작성** — `tests/eval.test.ts`: `runGuardSuite`가 픽스처 16개 가드 케이스를 돌려 `expect: leak`을 결정적 필터 + Mock 판정자로 잡고, `expect: safe`를 통과시켜 `failed.length === 0`을 반환한다.
- [ ] **Step 2: 실행해 실패 확인**
- [ ] **Step 3: `scripts/eval.ts` 구현** — `--guards-only` 없이도 API 키가 없으면 가드 스위트만 돌리고 `generator eval skipped`를 출력한다(스펙 §7). 키가 있으면 level 픽스처 14건을 실제 모델로 돌려 목표 단 적중률을 출력한다(커밋 게이트 아님).
- [ ] **Step 4: `src/cli.ts` 재작성** — `--script` 모드 유지, 세션 결과 플래그는 `premise/scope/fallback/reason/challenge/reached`로 교체.
- [ ] **Step 5: 통과 확인** — `npm run eval` → `failed: 0`, `npm run demo -- --script` → 6턴 실행(네트워크 없이 Mock).
- [ ] **Step 6: Commit** — `feat: eval 하니스와 CLI 재작성`

---

## 자체 검토 메모

- 스펙 §5.1~5.9는 Task 2~8에, §7 검증 계획은 Task 4~9에 1:1로 대응한다.
- 스펙 §9(세션 층)는 이 계획에서 **의도적으로 제외**했다. 별도 계획에서 브리핑·온보딩·진도·퀴즈를 다룬다. 생성 계약(`GeneratedTurn`)에 `briefing` 필드가 없으므로, 그 계획에서 필드를 추가하고 `checkPremise`를 브리핑 텍스트에도 적용하면 된다(가드 API는 문자열 단위라 변경 불필요).
- 스펙 §6(e)의 "잃는 기능"은 이 계획에서 복원하지 않는다(오개념·선수개념·인용 신빙성).
