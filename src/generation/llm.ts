/**
 * 생성 계약(타입)과 LLM 클라이언트. 플레이북 3단계(실천 13~16) 대응.
 */

import type { RetrievedSubgraph } from '../retrieval/subgraph.js';

/** 실천 14: 스캐폴딩 무브 3종 */
export type ScaffoldMove = '모범 제시' | '변형 유도' | '메타인지 코칭';

/** 실천 16: 구조화 출력 (모든 질문은 노드 ID 인용을 가져야 한다) */
export interface GeneratedQuestion {
  studentQuestionClassification: { type: string; level: number };
  scaffoldMove: ScaffoldMove;
  nextQuestion: string;
  citedNodeIds: string[];
}

/** LLM 클라이언트에 전달되는 턴 컨텍스트 */
export interface GenerationContext {
  subgraph: RetrievedSubgraph;
  childUtterance: string;
  /** 아이 질문의 분류 결과 (분류기 산출) */
  childClassification: { type: string; level: number };
  /** 이번 턴 목표 사다리 단 (보통 아이 단 + 1, 실천 9/14) */
  targetLevel: number;
  /** 이번 턴에 사용할 스캐폴딩 무브 */
  scaffoldMove: ScaffoldMove;
  /** 직전 AI 질문 (변형 유도/메타인지 무브에서 참조) */
  previousQuestion?: string;
}

/**
 * LLM 이 생성하는 것: 질문 **텍스트**.
 *
 * 구조화 출력(분류·사다리 단·인용 노드)은 LLM 이 unreliable 한 경우가 많으므로
 * (glm-5.3-flash 등 reasoning 모델은 JSON 계약을 지키지 못함) 메타데이터는
 * 그래프에서 결정적으로 채우고, 모델은 질문 문장만 생성하게 한다.
 */
export interface GeneratedQuestionText {
  nextQuestion: string;
}

export interface LlmClient {
  readonly name: string;
  generateQuestion(ctx: GenerationContext): Promise<GeneratedQuestion>;
}

/**
 * LLM 출력에 우리가 결정적으로 메타데이터를 채워 완전한 계약으로 만든다.
 * (플레이북 실천 16의 인용은 그래프에서 온다)
 */
export function completeGeneratedQuestion(
  text: GeneratedQuestionText,
  ctx: GenerationContext,
): GeneratedQuestion {
  const rung =
    ctx.subgraph.ladder.find((r) => r.level === ctx.targetLevel) ??
    ctx.subgraph.ladder.find((r) => r.level === ctx.targetLevel - 1) ??
    ctx.subgraph.ladder[0];

  const citedNodeIds = [ctx.subgraph.conceptId];
  if (rung) citedNodeIds.push(rung.typeId);
  for (const p of ctx.subgraph.prerequisites.slice(0, 2)) citedNodeIds.push(p.id);

  return {
    studentQuestionClassification: rung
      ? { type: rung.typeName, level: rung.level }
      : { type: ctx.childClassification.type, level: ctx.childClassification.level },
    scaffoldMove: ctx.scaffoldMove,
    nextQuestion: text.nextQuestion.trim(),
    citedNodeIds,
  };
}
