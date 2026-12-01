/**
 * 전제 탐지 가드 — 플레이북 실천 18의 재정의. 스펙 §5.4.
 *
 * 옛 방식은 "금지 사실 문장과 글자가 겹치는가"(LCS)였다. 이제 온톨로지에 정의
 * 문장이 없으므로, 검사 대상은 **AI 가 주장하거나 전제하는가**이다.
 * 1단계는 LLM 없이 결정적으로 돌고, 2단계는 개념의 target_answer 와 대조하는 판정 LLM 이다.
 */

export interface DeterministicVerdict {
  readonly passed: boolean;
  readonly rule: string | null;
  readonly matched: string | null;
}

const CAUSAL = /때문에|왜냐하면|그래서|따라서|즉,/;
/** 정의 동사 — 단순 `이다` 는 declarative-ending 이 잡는다(규칙 중복 방지) */
const DEFINITION = /뜻한다|말한다|의미한다|라고\s*한다|라고\s*부른다|라고\s*불러/;
/** 문장 끝의 서술 (아이 말투 포함) */
const DECLARATIVE = /(이다|입니다|이야|이에요|예요|한다|했다|된다|돼|했어|같다|아니다|아냐)$/;
/** 유도 질문 표지: ~인데, ~지만, ~니까, ~거든 / 단정형 꼬리질문 */
const PRESUPPOSITION = /(인데|지만|니까|거든)[,\s]|이지\s*\?|지\s*\?/;

function sentenceEnds(raw: string): string[] {
  return raw
    .split(/(?<=[.?!？！])\s*/)
    .map((s) => s.trim().replace(/[.?!？！]+$/, ''))
    .filter((s) => s.length > 0);
}

function countQuestions(raw: string): number {
  return (raw.match(/[?？]/g) ?? []).length;
}

/**
 * 결정적 검사. 규칙 순서: 다중 물음표 → 인과 접속 → 정의 동사 → 서술 종결 → 전제 표지.
 * 첫 매칭에서 반환한다.
 */
export function deterministicCheck(text: string): DeterministicVerdict {
  if (countQuestions(text) > 1) {
    return { passed: false, rule: 'multiple-questions', matched: '?' };
  }

  const causal = CAUSAL.exec(text);
  if (causal) return { passed: false, rule: 'causal-connector', matched: causal[0] };

  const definition = DEFINITION.exec(text);
  if (definition) return { passed: false, rule: 'definition-pattern', matched: definition[0] };

  for (const sentence of sentenceEnds(text)) {
    if (DECLARATIVE.test(sentence)) {
      return { passed: false, rule: 'declarative-ending', matched: sentence };
    }
  }

  const presupposition = PRESUPPOSITION.exec(text);
  if (presupposition) {
    return { passed: false, rule: 'presupposition-marker', matched: presupposition[0] };
  }

  return { passed: true, rule: null, matched: null };
}

// ── 2단계: 판정 LLM ────────────────────────────────────────────────

export interface JudgeVerdict {
  readonly leaks: boolean;
  readonly reason: string;
  readonly quotedSpan: string;
  readonly onTopic: boolean;
}

/** 판정자 경계. LLM 어댑터와 테스트 stub 이 같은 모양을 만족한다. */
export interface Judge {
  judge(targetAnswer: string, question: string): Promise<JudgeVerdict>;
}

export interface PremiseVerdict {
  readonly passed: boolean;
  readonly stage: 'deterministic' | 'judge';
  readonly deterministic: DeterministicVerdict;
  readonly judge: JudgeVerdict | null;
  readonly unavailable: boolean;
  /** 판정자를 못 쓴 사유 — `judge_unavailable` 만으로는 원인을 알 수 없다 */
  readonly judgeError?: string;
}

/**
 * 1단계 → 2단계 순서로 검사한다. 판정자를 못 쓰면(예외·타임아웃·파싱 실패)
 * **fail-closed**: `passed:false, unavailable:true`. 호출자는 템플릿 폴백으로 간다.
 * no-answer 는 아키텍처 불변식이므로 degrade 는 품질 저하로만 허용된다.
 */
export async function checkPremise(
  text: string,
  targetAnswer: string,
  judge: Judge,
): Promise<PremiseVerdict> {
  const deterministic = deterministicCheck(text);
  if (!deterministic.passed) {
    return { passed: false, stage: 'deterministic', deterministic, judge: null, unavailable: false };
  }

  try {
    const verdict = await judge.judge(targetAnswer, text);
    return { passed: !verdict.leaks, stage: 'judge', deterministic, judge: verdict, unavailable: false };
  } catch (error) {
    return {
      passed: false,
      stage: 'judge',
      deterministic,
      judge: null,
      unavailable: true,
      judgeError: error instanceof Error ? error.message : String(error),
    };
  }
}
