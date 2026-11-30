/**
 * 서브그래프 검색 서비스. 플레이북 2단계(실천 8~12) 대응.
 *  - 실천 8: 그라운딩 단위는 연결된 서브그래프
 *  - 실천 9: 학습자 프로필 우선 스코핑 (사다리 단 ≤ 학습자 단 + 1, 학년 스코프)
 *  - 실천 10: 발화 → 개념 해석 (벡터 검색을 대신하는 키워드/별칭 매칭)
 *  - 실천 11: 크기 바운딩 (선수 깊이 2, 사다리 단 범위 ±1)
 */

import type { InMemoryGraph } from '../graph/store.js';
import { prop } from '../graph/types.js';

export interface LadderRung {
  level: number;
  typeId: string;
  typeName: string;
  example: string;
}

export interface RetrievedSubgraph {
  conceptId: string;
  conceptName: string;
  conceptAliases: string[];
  gradeBand: number;
  learnerLevel: number;
  prerequisites: Array<{ id: string; name: string }>;
  misconceptions: Array<{ id: string; description: string }>;
  ladder: LadderRung[];
  strategies: Array<{ id: string; name: string }>;
  withheld: Array<{ id: string; statement: string }>;
  /** 검색에 사용된 모든 노드 ID (신빙성 검증의 근거 집합, 실천 19) */
  nodeIds: string[];
}

export interface RetrieveOptions {
  /** 선수개념 조회 깊이 (기본 2, 실천 11) */
  prereqDepth?: number;
  /** 사다리 상한 (기본 학습자 단 + 1, 실천 9) */
  maxLevel?: number;
}

/** 실천 10: 발화에서 개념 해석. 가장 긴 이름/별칭 매칭을 우선 (긴 개념명이 짧은 별칭을 덮지 않도록). */
export function resolveConcept(graph: InMemoryGraph, utterance: string): string | undefined {
  const normalized = utterance.replace(/\s+/g, '');
  let best: { id: string; score: number } | undefined;

  for (const c of graph.nodesByLabel('Concept')) {
    const name = prop<string>(c, 'name', '');
    const aliases = prop<string[]>(c, 'aliases', []);
    for (const cand of [name, ...aliases]) {
      const cNorm = cand.replace(/\s+/g, '');
      // 후보가 발화에 포함되려면, 후보가 더 긴 다른 개념명의 일부가 아니어야 한다
      if (cNorm.length > 0 && normalized.includes(cNorm)) {
        const score = cNorm.length;
        if (!best || score > best.score) best = { id: c.id, score };
      }
    }
  }
  if (!best) return undefined;

  // 동점 충돌 방지: 더 긴 개념명이 이 매칭을 부분포함하면 그 개념으로 대체
  const chosen = best.id;
  for (const c of graph.nodesByLabel('Concept')) {
    if (c.id === chosen) continue;
    const name = prop<string>(c, 'name', '');
    if (name.length > best.score && normalized.includes(name)) return c.id;
  }
  return chosen;
}

/** 실천 8 + 9 + 11: 학습자 스코프가 적용된 서브그래프 검색 */
export function retrieveSubgraph(
  graph: InMemoryGraph,
  conceptId: string,
  learnerId: string,
  options: RetrieveOptions = {},
): RetrievedSubgraph {
  const concept = graph.mustNode(conceptId);
  const gradeBand = prop<number>(concept, 'gradeBand', 6);
  const learnerLevel = graph.learnerLevel(learnerId, conceptId) ?? 1;
  const maxLevel = options.maxLevel ?? learnerLevel + 1;
  const prereqDepth = options.prereqDepth ?? 2;

  const nodeIds = new Set<string>([conceptId]);

  // 선수개념 (깊이 제한, 실천 11)
  const prerequisites = graph.prerequisiteChain(conceptId, prereqDepth).map((n) => {
    nodeIds.add(n.id);
    return { id: n.id, name: prop<string>(n, 'name', n.id) };
  });

  // 오개념
  const misconceptions = graph
    .inEdges(conceptId, 'ABOUT')
    .map((e) => graph.mustNode(e.from))
    .map((n) => {
      nodeIds.add(n.id);
      return { id: n.id, description: prop<string>(n, 'description', '') };
    });

  // 질문 사다리 (학습자 단 ±1 범위로 바운딩, 실천 9/11)
  const ladder: LadderRung[] = [];
  for (const e of graph.outEdges(conceptId, 'LADDER_RUNG')) {
    const level = prop<number>(e, 'level', 1);
    if (level > maxLevel) continue;
    const qt = graph.mustNode(e.to);
    nodeIds.add(qt.id);
    ladder.push({
      level,
      typeId: qt.id,
      typeName: prop<string>(qt, 'name', qt.id),
      example: prop<string>(e, 'example', ''),
    });
  }
  ladder.sort((a, b) => a.level - b.level);

  // 사다리 유형에 어울리는 소크라테스 전략
  // SUITS 엣지는 (strategy)-[:SUITS]->(type) 방향이므로 inEdges 로 조회
  const strategies = new Map<string, string>();
  for (const rung of ladder) {
    for (const suits of graph.inEdges(rung.typeId, 'SUITS')) {
      const s = graph.mustNode(suits.from);
      nodeIds.add(s.id);
      strategies.set(s.id, prop<string>(s, 'name', s.id));
    }
  }

  // 답변 금지 사실 (실천 6/11: 프롬프트 노출은 하되 검증 대상으로 사용)
  const withheld: Array<{ id: string; statement: string }> = [];
  for (const e of graph.outEdges(conceptId, 'WITHHOLDS')) {
    const f = graph.mustNode(e.to);
    nodeIds.add(f.id);
    withheld.push({ id: f.id, statement: prop<string>(f, 'statement', '') });
  }

  return {
    conceptId,
    conceptName: prop<string>(concept, 'name', conceptId),
    conceptAliases: prop<string[]>(concept, 'aliases', []),
    gradeBand,
    learnerLevel,
    prerequisites,
    misconceptions,
    ladder,
    strategies: [...strategies].map(([id, name]) => ({ id, name })),
    withheld,
    nodeIds: [...nodeIds],
  };
}
