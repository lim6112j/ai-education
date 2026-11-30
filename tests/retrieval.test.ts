import { describe, expect, it } from 'vitest';
import { buildSeedGraph } from '../src/graph/seed.js';
import { resolveConcept, retrieveSubgraph } from '../src/retrieval/subgraph.js';

describe('개념 해석 (실천 10)', () => {
  const g = buildSeedGraph();

  it('긴 개념명이 짧은 별칭을 덮지 않는다', () => {
    // "부분집합" 안에 "집합" 이 포함되므로, 부분집합 질문은 subset 이어야 한다
    expect(resolveConcept(g, '부분집합이 뭐야?')).toBe('subset');
    expect(resolveConcept(g, '진부분집합은 뭐가 다른 거야?')).toBe('proper-subset');
    expect(resolveConcept(g, '공집합도 부분집합이야?')).toBe('subset');
  });

  it('매칭 없으면 undefined', () => {
    expect(resolveConcept(g, '오늘 날씨가 좋다')).toBeUndefined();
  });
});

describe('서브그래프 검색 (실천 8/9/11)', () => {
  it('학습자 단 + 1 이상의 사다리는 검색하지 않는다', () => {
    const g = buildSeedGraph();
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    expect(sg.learnerLevel).toBe(1);
    expect(sg.ladder.map((r) => r.level)).toEqual([1, 2]);
  });

  it('학습자 단이 오르면 상위 사다리가 열린다', () => {
    const g = buildSeedGraph();
    g.setLearnerLevel('learner-demo', 'subset', 3, '2026-11-29T00:00:00Z');
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    expect(sg.ladder.map((r) => r.level)).toEqual([1, 2, 3, 4]);
  });

  it('서브그래프에 개념·선수개념·오개념·전략·금지 사실이 모두 포함된다', () => {
    const g = buildSeedGraph();
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    expect(sg.conceptId).toBe('subset');
    expect(sg.prerequisites.map((p) => p.id)).toContain('set');
    expect(sg.misconceptions.length).toBeGreaterThan(0);
    expect(sg.strategies.length).toBeGreaterThan(0);
    expect(sg.withheld.some((w) => w.id === 'fact-subset-def')).toBe(true);
    expect(sg.nodeIds).toContain('subset');
  });

  it('선수 깊이를 제한한다', () => {
    const g = buildSeedGraph();
    const shallow = retrieveSubgraph(g, 'proper-subset', 'learner-demo', { prereqDepth: 1 });
    const deep = retrieveSubgraph(g, 'proper-subset', 'learner-demo', { prereqDepth: 2 });
    // proper-subset → subset (1단계), subset → set (2단계)
    expect(shallow.prerequisites.map((p) => p.id)).toEqual(['subset']);
    expect(deep.prerequisites.map((p) => p.id)).toContain('set');
  });
});
