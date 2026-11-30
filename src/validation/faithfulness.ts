/**
 * 신빙성(근거 충족) 검증. 플레이북 실천 19 대응.
 *  1. 인용 노드 ID 가 실제로 검색된 서브그래프에 존재하는가
 *  2. 사다리 단이 학습자 수준 제약(±1단)을 지켰는가
 *  3. 질문 유형이 허용된 유형 집합에 있는가
 */

import type { GeneratedQuestion } from '../generation/llm.js';
import type { RetrievedSubgraph } from '../retrieval/subgraph.js';

export interface FaithfulnessResult {
  passed: boolean;
  reasons: string[];
}

export function checkFaithfulness(
  generated: GeneratedQuestion,
  subgraph: RetrievedSubgraph,
  learnerLevel: number,
): FaithfulnessResult {
  const reasons: string[] = [];
  const subgraphNodeIds = new Set(subgraph.nodeIds);

  // 1. 인용 노드 존재 검증 (인용 없는 출력은 즉시 기각)
  if (generated.citedNodeIds.length === 0) {
    reasons.push('cited_node_ids 가 비어 있다 (근거 없는 질문)');
  } else {
    for (const id of generated.citedNodeIds) {
      if (!subgraphNodeIds.has(id)) {
        reasons.push(`인용 노드 ${id} 가 검색된 서브그래프에 없다`);
      }
    }
  }

  // 2. 사다리 단 제약: |생성 단 - 학습자 단| <= 1
  const level = generated.studentQuestionClassification.level;
  if (Math.abs(level - learnerLevel) > 1) {
    reasons.push(
      `사다리 단 ${level} 이 학습자 단 ${learnerLevel} 의 ±1 범위를 벗어났다`,
    );
  }

  // 3. 질문 유형 검증
  const allowedTypes = new Set(subgraph.ladder.map((r) => r.typeName));
  if (allowedTypes.size > 0 && !allowedTypes.has(generated.studentQuestionClassification.type)) {
    reasons.push(
      `질문 유형 ${generated.studentQuestionClassification.type} 이 허용된 유형에 없다`,
    );
  }

  return { passed: reasons.length === 0, reasons };
}
