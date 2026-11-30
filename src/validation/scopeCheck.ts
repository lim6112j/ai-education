/**
 * 범위 검사 — faithfulness.ts 를 대체한다. 스펙 §5.5.
 *
 * 인용 노드가 사라졌으므로 검사 대상이 바뀌었다. 가장 단단하고 가장 흔히 깨지는
 * 규칙 하나(질문은 한 개)와, 판정자가 이미 준 주제 관련성 판단을 재사용한다.
 * 사다리 단 준수는 런타임 가드가 아니다 — 모델이 단을 보고하지 않으므로 텍스트에서
 * 알 수 없고, 비용 비대칭 원칙상 싼 쪽이므로 eval 이 측정한다(스펙 §5.5 수정).
 */

import type { JudgeVerdict } from './premiseGuard.js';

export interface ScopeVerdict {
  readonly passed: boolean;
  readonly reasons: string[];
}

export function checkScope(question: string, judge: JudgeVerdict | null): ScopeVerdict {
  const reasons: string[] = [];

  const questionMarks = (question.match(/[?？]/g) ?? []).length;
  if (questionMarks !== 1) reasons.push('not-a-single-question');

  if (judge !== null && !judge.onTopic) reasons.push('off-topic');

  return { passed: reasons.length === 0, reasons };
}
