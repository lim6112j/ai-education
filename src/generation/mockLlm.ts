/**
 * 결정적 Mock 클라이언트. API 키 없이 파이프라인 전체와 테스트를 돌린다.
 * 질문은 레벨별 템플릿(스펙 §5.8), 판정은 정규화 LCS stub.
 */

import type { GenerationContext, GeneratedTurn, LlmClient } from './llm.js';
import type { JudgeVerdict } from '../validation/premiseGuard.js';
import { longestCommonSubstring, normalizeText } from '../validation/text.js';

const TEMPLATES: ReadonlyArray<(concept: string) => string> = [
  (c) => `${c}에 대해 네가 아는 걸 하나 말해 볼까?`,
  (c) => `${c}에 대해 왜 필요하다고 생각해?`,
  (c) => `${c}을 쓸 수 있는 예를 하나 찾아볼까?`,
  (c) => `${c}과 비슷해 보이는 것과 무엇이 다를까?`,
  (c) => `${c}을 배우면 어디에 쓸 수 있을까?`,
];

/** 레벨 1~5 템플릿. 범위를 벗어나면 클램프한다. */
export function templateQuestion(conceptName: string, level: number): string {
  const index = Math.min(Math.max(Math.round(level), 1), TEMPLATES.length) - 1;
  const template = TEMPLATES[index] ?? TEMPLATES[0];
  if (!template) throw new Error('no template available');
  return template(conceptName);
}

/** 판정 stub 이 누출로 보는 최소 공통 길이 */
export const MOCK_LEAK_MIN_CHARS = 6;

export class MockLlmClient implements LlmClient {
  readonly name = 'mock';

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn> {
    return { question: templateQuestion(ctx.context.conceptName, ctx.targetLevel) };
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
