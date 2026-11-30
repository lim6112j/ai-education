import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { InMemoryGraph } from '../src/graph/store.js';
import { loadCurriculum, parseCurriculum, parseTaxonomy } from '../src/graph/curriculum.js';

const SETS = readFileSync('data/curriculum/sets.yaml', 'utf8');
const TAXONOMY = readFileSync('data/taxonomy.yaml', 'utf8');

describe('개념 인덱스 로더 (실천 1/5/6)', () => {
  it('집합 도메인의 개념 14개를 읽고 target_answer를 보존한다', () => {
    const concepts = parseCurriculum(SETS);
    expect(concepts).toHaveLength(14);
    const empty = concepts.find((c) => c.id === 'empty-set');
    expect(empty?.targetAnswer).toBe('공집합은 모든 집합의 부분집합이다');
    expect(empty?.grade).toBe(6);
  });

  it('target_answer가 비면 로드를 거부한다 (조용한 통과 금지)', () => {
    const broken = `
concepts:
  - id: set
    name: 집합
    grade: 5
    aliases: []
    target_answer: "   "
`;
    expect(() => parseCurriculum(broken)).toThrow(/target_answer/);
  });

  it('차집합의 별칭에서 "빼기"를 제거했다 (개념 오해석 방지)', () => {
    const concepts = parseCurriculum(SETS);
    const diff = concepts.find((c) => c.id === 'difference');
    expect(diff?.aliases).toEqual([]);
    expect(concepts.some((c) => c.aliases.includes('빼기'))).toBe(false);
  });

  it('전역 분류체계는 질문 유형 5단과 전략 6종이다', () => {
    const taxonomy = parseTaxonomy(TAXONOMY);
    expect(taxonomy.questionTypes.map((t) => t.level)).toEqual([1, 2, 3, 4, 5]);
    expect(taxonomy.strategies).toHaveLength(6);
  });

  it('loadCurriculum이 그래프에 Concept 노드와 분류체계를 적재한다', () => {
    const graph = new InMemoryGraph();
    const { concepts, taxonomy } = loadCurriculum(graph, 'data/curriculum/sets.yaml', 'data/taxonomy.yaml');
    expect(concepts).toHaveLength(14);
    const node = graph.mustNode('empty-set');
    expect(node.label).toBe('Concept');
    expect(node.props['targetAnswer']).toBe('공집합은 모든 집합의 부분집합이다');
    expect(graph.nodesByLabel('QuestionType')).toHaveLength(taxonomy.questionTypes.length);
    expect(graph.nodesByLabel('SocraticStrategy')).toHaveLength(6);
  });
});
