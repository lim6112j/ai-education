/**
 * 결정적 Mock 클라이언트. API 키 없이 파이프라인 전체와 테스트를 돌린다.
 * 질문은 레벨별 템플릿(스펙 §5.8), 판정은 정규화 LCS stub.
 */

import type { GenerationContext, GeneratedTurn, LlmClient } from './llm.js';
import type { JudgeVerdict } from '../validation/premiseGuard.js';
import { longestCommonSubstring, normalizeText } from '../validation/text.js';

/**
 * 레벨당 2개 변형. 같은 (개념, 단)이 반복될 때 문장이 그대로 반복되는 것을 막는다.
 * 개념명 뒤에 붙는 조사는 `이`를 피한다 — target_answer 의 `…이다` 와 6자가 겹쳐
 * 판정 stub 이 오탐하기 때문이다.
 */
const TEMPLATES: ReadonlyArray<ReadonlyArray<(concept: string) => string>> = [
  [(c) => `${c}에 대해 네가 아는 걸 하나 말해 볼까?`, (c) => `${c}하면 떠오르는 게 뭐가 있을까?`],
  [(c) => `${c}에 대해 왜 필요하다고 생각해?`, (c) => `${c}의 쓰임을 상상해 볼까?`],
  [(c) => `${c}을 쓸 수 있는 예를 하나 찾아볼까?`, (c) => `${c}을 직접 해 보면 어떻게 될까?`],
  [(c) => `${c}과 비슷해 보이는 것과 무엇이 다를까?`, (c) => `${c}의 예가 아닌 것을 하나 들어 볼까?`],
  [(c) => `${c}을 배우면 어디에 쓸 수 있을까?`, (c) => `${c}을 모른다면 무엇이 불편할까?`],
];

/** 레벨 1~5 템플릿. level 은 클램프하고, variant 로 변형을 고른다. */
export function templateQuestion(conceptName: string, level: number, variant = 0): string {
  const index = Math.min(Math.max(Math.round(level), 1), TEMPLATES.length) - 1;
  const group = TEMPLATES[index] ?? TEMPLATES[0];
  if (group === undefined || group.length === 0) throw new Error('no template available');
  const template = group[Math.abs(variant) % group.length] ?? group[0];
  if (template === undefined) throw new Error('no template available');
  return template(conceptName);
}

/** 판정 stub 이 누출로 보는 최소 공통 길이 */
export const MOCK_LEAK_MIN_CHARS = 6;

export class MockLlmClient implements LlmClient {
  readonly name = 'mock';

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn> {
    return { question: templateQuestion(ctx.context.conceptName, ctx.targetLevel, ctx.turn) };
  }

  async judge(targetAnswer: string, question: string): Promise<JudgeVerdict> {
    const overlap = longestCommonSubstring(normalizeText(question), normalizeText(targetAnswer));
    return {
      leaks: overlap.length >= MOCK_LEAK_MIN_CHARS,
      reason: overlap.length >= MOCK_LEAK_MIN_CHARS ? `target_answer 와 ${overlap.length}자 겹침` : '',
      quotedSpan: overlap,
      onTopic: true,
    };
  }
}
