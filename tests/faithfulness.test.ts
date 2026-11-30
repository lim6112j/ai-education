import { describe, expect, it } from 'vitest';
import { buildSeedGraph } from '../src/graph/seed.js';
import { retrieveSubgraph } from '../src/retrieval/subgraph.js';
import { checkFaithfulness } from '../src/validation/faithfulness.js';
import type { GeneratedQuestion } from '../src/generation/llm.js';

const g = buildSeedGraph();

function base(overrides: Partial<GeneratedQuestion> = {}): GeneratedQuestion {
  return {
    studentQuestionClassification: { type: '이해', level: 2 },
    scaffoldMove: '모범 제시',
    nextQuestion: 'A와 B 두 집합이 있을 때 어떤 관계일까?',
    citedNodeIds: ['subset', 'understand'],
    ...overrides,
  };
}

describe('신빙성 검증 (실천 19)', () => {
  it('인용 노드가 서브그래프에 있으면 통과', () => {
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    const r = checkFaithfulness(base(), sg, sg.learnerLevel);
    expect(r.passed).toBe(true);
    expect(r.reasons).toEqual([]);
  });

  it('인용이 없으면 기각한다', () => {
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    const r = checkFaithfulness(base({ citedNodeIds: [] }), sg, sg.learnerLevel);
    expect(r.passed).toBe(false);
    expect(r.reasons.join(' ')).toContain('cited_node_ids');
  });

  it('서브그래프에 없는 노드를 인용하면 기각한다', () => {
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    const r = checkFaithfulness(base({ citedNodeIds: ['nonexistent-node'] }), sg, sg.learnerLevel);
    expect(r.passed).toBe(false);
    expect(r.reasons.join(' ')).toContain('nonexistent-node');
  });

  it('학습자 단 ±1 범위를 벗어나면 기각한다', () => {
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    const r = checkFaithfulness(
      base({ studentQuestionClassification: { type: '평가', level: 5 } }),
      sg,
      sg.learnerLevel,
    );
    expect(r.passed).toBe(false);
    expect(r.reasons.join(' ')).toContain('±1');
  });

  it('허용되지 않은 질문 유형이면 기각한다', () => {
    const sg = retrieveSubgraph(g, 'subset', 'learner-demo');
    const r = checkFaithfulness(
      base({ studentQuestionClassification: { type: '존재하지않는유형', level: 2 } }),
      sg,
      sg.learnerLevel,
    );
    expect(r.passed).toBe(false);
    expect(r.reasons.join(' ')).toContain('질문 유형');
  });
});
