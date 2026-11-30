/**
 * 그래프 스키마 타입 정의.
 * 플레이북(docs/ontology-grounded-llm-playbook.md §3 참조 스키마)과 1:1 대응.
 */

export type NodeLabel =
  | 'Concept'
  | 'QuestionType'
  | 'SocraticStrategy'
  | 'Learner'
  | 'Fact'
  | 'Misconception'
  | 'LearningObjective'
  | 'Standard';

export type EdgeLabel =
  | 'PREREQUISITE_OF'
  | 'TAUGHT_IN_GRADE'
  | 'SUPPORTS'
  | 'ALIGNS_TO'
  | 'ABOUT'
  | 'LADDER_RUNG'
  | 'SUITS'
  | 'WITHHOLDS'
  | 'AT_LEVEL'
  | 'ASKED';

export type PropValue = string | number | boolean | readonly string[];

export interface GraphNode {
  readonly id: string;
  readonly label: NodeLabel;
  readonly props: Readonly<Record<string, PropValue>>;
}

export interface GraphEdge {
  readonly id: string;
  readonly label: EdgeLabel;
  readonly from: string;
  readonly to: string;
  props: Record<string, PropValue>;
}

/** 타입 안전한 속성 접근 헬퍼 (노드/엣지 공용) */
export function prop<T extends PropValue>(
  target: GraphNode | GraphEdge,
  key: string,
  fallback: T,
): T {
  const v = target.props[key];
  return v === undefined ? fallback : (v as T);
}
