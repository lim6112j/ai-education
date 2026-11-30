import { describe, expect, it } from 'vitest';
import { buildTurnContext, resolveConcept } from '../src/retrieval/context.js';
import { buildTestGraph } from './helpers.js';

const { graph, taxonomy } = buildTestGraph();

describe('개념 해석 (실천 10)', () => {
  it('발화에 포함된 가장 긴 개념명을 고른다', () => {
    expect(resolveConcept(graph, '공집합은 뭐야?')).toBe('empty-set');
    expect(resolveConcept(graph, '진부분집합은 뭐가 다른 거야?')).toBe('proper-subset');
  });

  it('개념이 없는 발화는 undefined (크래시 없이 확인 질문으로 가야 한다)', () => {
    expect(resolveConcept(graph, '왜 그런 거야?')).toBeUndefined();
  });

  it('일반 산술의 "빼기"는 차집합으로 오해석되지 않는다', () => {
    expect(resolveConcept(graph, '5 빼기 3은?')).toBeUndefined();
  });

  it('여러 개념이 겹치면 최장 매칭이 이긴다 (스펙 §5.3: 최장 매칭)', () => {
    expect(resolveConcept(graph, '공집합의 부분집합을 찾아볼 수 있을까?')).toBe('subset');
  });
});

describe('턴 컨텍스트 조립', () => {
  it('개념 속성·학습자 단·분류체계를 담는다', () => {
    const ctx = buildTurnContext(graph, 'empty-set', 'learner-demo', taxonomy);
    expect(ctx.conceptId).toBe('empty-set');
    expect(ctx.conceptName).toBe('공집합');
    expect(ctx.gradeBand).toBe(6);
    expect(ctx.targetAnswer).toBe('공집합은 모든 집합의 부분집합이다');
    expect(ctx.learnerLevel).toBe(1);
    expect(ctx.allowedTypes).toHaveLength(5);
    expect(ctx.allowedTypes.map((t) => t.level)).toEqual([1, 2, 3, 4, 5]);
    expect(ctx.strategies).toHaveLength(6);
  });

  it('학습자 단이 있으면 그 값을 쓴다', () => {
    const { graph: g, taxonomy: t } = buildTestGraph();
    g.setLearnerLevel('learner-demo', 'subset', 3, '2026-11-30T00:00:00Z');
    expect(buildTurnContext(g, 'subset', 'learner-demo', t).learnerLevel).toBe(3);
  });
});
