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

export interface LlmClient {
  readonly name: string;
  generateQuestion(ctx: GenerationContext): Promise<GeneratedQuestion>;
}
