/**
 * 결정적 Mock LLM 클라이언트.
 * API 키 없이 파이프라인 전체를 실행·테스트할 수 있도록,
 * 검색된 사다리의 예시 질문을 목표 단에서 선택해 결정적으로 반환한다.
 * (실제 LLM 으로 교체 시 동일 인터페이스 구현만 바꾸면 된다.)
 */

import type { GenerationContext, GeneratedQuestion, LlmClient } from './llm.js';

export class MockLlmClient implements LlmClient {
  readonly name = 'mock';

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedQuestion> {
    const sg = ctx.subgraph;

    // 목표 단 → 없으면 한 단 아래 → 없으면 가장 낮은 단
    const rung =
      sg.ladder.find((r) => r.level === ctx.targetLevel) ??
      sg.ladder.find((r) => r.level === ctx.targetLevel - 1) ??
      sg.ladder[0];

    if (!rung) {
      throw new Error(`no ladder rung available for concept ${sg.conceptId}`);
    }

    const citedNodeIds = [sg.conceptId, rung.typeId];

    let nextQuestion = rung.example;
    if (ctx.scaffoldMove === '변형 유도') {
      nextQuestion = `"${rung.example}" — 이 질문을 네 말로 바꿔서 다시 물어볼 수 있을까?`;
    } else if (ctx.scaffoldMove === '메타인지 코칭') {
      nextQuestion = `방금 한 질문은 어떤 종류의 질문이었을까? "${rung.example}" 와 비교하면 어떨까?`;
    }

    return {
      studentQuestionClassification: {
        type: rung.typeName,
        level: rung.level,
      },
      scaffoldMove: ctx.scaffoldMove,
      nextQuestion,
      citedNodeIds,
    };
  }
}
