/**
 * 개념 해석 + 턴 컨텍스트 조립. 스펙 §5.3 step 1/5.
 *
 * 서브그래프 검색은 사라졌다(선수관계·사다리가 데이터에서 제거됨). 남은 일은
 * "발화가 어느 개념에 관한 것인가"를 정하고, 그 개념의 target_answer·학년대·
 * 학습자 단·전역 분류체계를 한 덩어리로 넘기는 것이다.
 */

import type { InMemoryGraph } from '../graph/store.js';
import type { TaxonomyRecord } from '../graph/curriculum.js';
import { prop } from '../graph/types.js';

export interface TurnContext {
  readonly conceptId: string;
  readonly conceptName: string;
  readonly conceptAliases: string[];
  readonly gradeBand: number;
  readonly targetAnswer: string;
  readonly learnerLevel: number;
  readonly allowedTypes: Array<{ level: number; name: string }>;
  readonly strategies: string[];
}

/**
 * 발화에서 개념을 해석한다. 공백을 제거한 뒤 이름/별칭이 포함되는지 보고,
 * **가장 긴 매칭**을 고른다(동점이면 먼저 만난 쪽). 매칭이 없으면 undefined —
 * 호출자는 크래시 대신 개념 확인 질문으로 가야 한다.
 */
export function resolveConcept(graph: InMemoryGraph, utterance: string): string | undefined {
  const normalized = utterance.replace(/\s+/g, '');
  let best: { id: string; score: number } | undefined;

  for (const c of graph.nodesByLabel('Concept')) {
    const name = prop<string>(c, 'name', '');
    const aliases = prop<string[]>(c, 'aliases', []);
    for (const candidate of [name, ...aliases]) {
      const term = candidate.replace(/\s+/g, '');
      if (term.length === 0 || !normalized.includes(term)) continue;
      if (!best || term.length > best.score) best = { id: c.id, score: term.length };
    }
  }

  return best?.id;
}

/** 개념 속성 + 학습자 단 + 전역 분류체계를 한 덩어리로 조립한다. */
export function buildTurnContext(
  graph: InMemoryGraph,
  conceptId: string,
  learnerId: string,
  taxonomy: TaxonomyRecord,
): TurnContext {
  const concept = graph.mustNode(conceptId);

  return {
    conceptId,
    conceptName: prop<string>(concept, 'name', conceptId),
    conceptAliases: prop<string[]>(concept, 'aliases', []),
    gradeBand: prop<number>(concept, 'gradeBand', 6),
    targetAnswer: prop<string>(concept, 'targetAnswer', ''),
    learnerLevel: graph.learnerLevel(learnerId, conceptId) ?? 1,
    allowedTypes: taxonomy.questionTypes
      .map((t) => ({ level: t.level, name: t.name }))
      .sort((a, b) => a.level - b.level),
    strategies: taxonomy.strategies.map((s) => s.name),
  };
}
