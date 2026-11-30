/**
 * 수학 '집합' 도메인 시드 데이터 (초등 5~6학년 수준).
 * 플레이북 1단계 실천 1~7 대응:
 *   1 개념/선수개념/학년대 노드화, 2 학습목표/기준 정렬, 3 오개념 인코딩,
 *   4 질문 분류체계(소크라테스 6유형 × 품질 사다리), 5 질문 사다리,
 *   6 답변 금지 맵, 7 단일 진실 원천(curriculum 계층).
 */

import { InMemoryGraph } from './store.js';

export function buildSeedGraph(): InMemoryGraph {
  const g = new InMemoryGraph();

  // ── 실천 4: 질문 분류체계 ─────────────────────────────
  // 품질 수준 (Bloom 류): 회상(1) → 이해(2) → 적용(3) → 분석(4) → 평가(5)
  const questionTypes: Array<[string, string, number]> = [
    ['recall', '회상', 1],
    ['understand', '이해', 2],
    ['apply', '적용', 3],
    ['analyze', '분석', 4],
    ['evaluate', '평가', 5],
  ];
  for (const [id, name, level] of questionTypes) {
    g.addNode(id, 'QuestionType', { name, level });
  }

  // 소크라테스 질문 유형 (Paul & Elder 6유형)
  const strategies: Array<[string, string]> = [
    ['clarify', '명확화 질문'],
    ['assumption', '전제 탐구 질문'],
    ['evidence', '증거 탐구 질문'],
    ['alternative', '대안 관점 질문'],
    ['implication', '함의 탐구 질문'],
    ['meta', '질문에 대한 질문'],
  ];
  for (const [id, name] of strategies) {
    g.addNode(id, 'SocraticStrategy', { name });
  }

  // SUITS: 전략-유형 짝
  g.addEdge('SUITS', 'clarify', 'understand');
  g.addEdge('SUITS', 'evidence', 'understand');
  g.addEdge('SUITS', 'alternative', 'analyze');
  g.addEdge('SUITS', 'assumption', 'analyze');
  g.addEdge('SUITS', 'implication', 'evaluate');
  g.addEdge('SUITS', 'meta', 'understand');
  g.addEdge('SUITS', 'meta', 'evaluate');

  // ── 실천 1: 개념 / 학년대 ─────────────────────────────
  const concepts: Array<[string, string, number, string[]]> = [
    ['set', '집합', 5, ['모임', '집합이란']],
    ['element', '원소', 5, ['성분', '원소란']],
    ['listing-method', '원소나열법', 5, ['나열법']],
    ['condition-method', '조건제시법', 6, ['조건제시']],
    ['cardinality', '집합의 크기', 6, ['기수', '원소의 개수']],
    ['subset', '부분집합', 6, ['부분 집합']],
    ['proper-subset', '진부분집합', 6, ['진 부분집합']],
    ['intersection', '교집합', 6, ['∩']],
    ['union', '합집합', 6, ['∪']],
    ['difference', '차집합', 6, ['−', '빼기']],
    ['complement', '여집합', 6, ['여집합이란']],
    ['universal-set', '전체집합', 6, ['전체 집합']],
    ['empty-set', '공집합', 6, ['빈집합', '공 집합']],
    ['venn-diagram', '벤 다이어그램', 5, ['벤다이어그램', '벤그림']],
  ];
  for (const [id, name, gradeBand, aliases] of concepts) {
    g.addNode(id, 'Concept', { name, gradeBand, aliases });
  }

  // ── 선수개념 (실천 1) ─────────────────────────────
  const prerequisites: Array<[string, string]> = [
    ['element', 'set'],            // 원소 → 집합
    ['set', 'listing-method'],
    ['set', 'condition-method'],
    ['element', 'cardinality'],
    ['set', 'subset'],
    ['subset', 'proper-subset'],
    ['set', 'intersection'],
    ['set', 'union'],
    ['universal-set', 'complement'],
    ['intersection', 'difference'], // A-B = A ∩ B^c
    ['complement', 'difference'],
  ];
  for (const [pre, post] of prerequisites) {
    g.addEdge('PREREQUISITE_OF', pre, post);
  }

  // ── 실천 3: 오개념 ─────────────────────────────
  const misconceptions: Array<[string, string, string, string]> = [
    ['mis-empty-subset', '공집합은 아무 원소도 없으므로 어떤 집합의 부분집합도 아니다', '공집합은 모든 집합의 부분집합이다', 'empty-set'],
    ['mis-empty-part-of-empty', '공집합의 부분집합은 없다', '공집합의 부분집합은 공집합 자신이다', 'empty-set'],
    ['mis-subset-direction', 'A가 B의 부분집합이면 B도 A의 부분집합이다', '부분집합의 포함관계에는 방향이 있다', 'subset'],
    ['mis-dup-element', '{1, 1, 2}는 원소가 3개이다', '집합에서 원소는 중복되지 않는다', 'element'],
    ['mis-equal-cardinality', '원소의 개수가 같으면 두 집합은 같다', '두 집합이 같으려면 원소가 모두 같아야 한다', 'cardinality'],
    ['mis-complement-no-universal', '여집합은 전체집합을 밝히지 않아도 구할 수 있다', '여집합은 전체집합이 정해져야 의미가 있다', 'complement'],
  ];
  for (const [id, description, correctedBy, conceptId] of misconceptions) {
    g.addNode(id, 'Misconception', { description, correctedBy });
    g.addEdge('ABOUT', id, conceptId);
  }

  // ── 실천 5: 질문 사다리 ─────────────────────────────
  const ladders: Record<string, Array<[number, string, string]>> = {
    set: [
      [1, 'recall', '집합이란 무엇인가?'],
      [2, 'understand', '어떤 모음을 "잘 정해졌다"고 말할 수 있을까?'],
      [3, 'apply', '우리 반 친구 중 키가 140cm 이상인 친구를 집합으로 나타내볼 수 있을까?'],
      [4, 'analyze', "'예쁜 꽃의 모임'은 집합이 될 수 있을까, 없을까? 그 기준은 무엇인가?"],
      [5, 'evaluate', '생활에서 집합처럼 모임으로 생각할 수 있는 것은 무엇이 있을까?'],
    ],
    element: [
      [1, 'recall', '원소란 무엇인가?'],
      [2, 'understand', '"3은 집합 A의 원소이다"를 우리 말로 어떻게 말할까?'],
      [3, 'apply', 'A = {1, 2, 3}에서 5는 A의 원소일까?'],
      [4, 'analyze', '집합과 원소는 어떤 점이 다른가?'],
      [5, 'evaluate', '원소라는 말을 일상에서도 쓸 수 있을까?'],
    ],
    'listing-method': [
      [1, 'recall', '원소나열법이란 무엇인가?'],
      [2, 'understand', '원소나열법은 언제 쓰면 좋을까?'],
      [3, 'apply', '10 이하인 짝수를 원소나열법으로 나타내볼 수 있을까?'],
      [4, 'analyze', '원소가 아주 많을 때 원소나열법은 어떤 어려움이 있을까?'],
      [5, 'evaluate', '원소나열법과 조건제시법 중 어떤 것이 더 좋을까?'],
    ],
    'condition-method': [
      [1, 'recall', '조건제시법이란 무엇인가?'],
      [2, 'understand', '조건제시법은 언제 쓰면 좋을까?'],
      [3, 'apply', '3의 배수인 자연수를 조건제시법으로 나타내볼 수 있을까?'],
      [4, 'analyze', '조건제시법에서 조건은 어떻게 써야 할까?'],
      [5, 'evaluate', '어떤 때 원소나열법 대신 조건제시법을 쓰면 좋을까?'],
    ],
    cardinality: [
      [1, 'recall', '집합의 크기란 무엇인가?'],
      [2, 'understand', '집합의 크기는 원소를 나열한 순서와 관계가 있을까?'],
      [3, 'apply', 'A = {1, 2, 2, 3}의 크기는 몇일까?'],
      [4, 'analyze', '두 집합의 크기가 같으면 두 집합은 같다고 할 수 있을까?'],
      [5, 'evaluate', '집합의 크기를 세는 것이 왜 유용할까?'],
    ],
    subset: [
      [1, 'recall', '부분집합이란 무엇인가?'],
      [2, 'understand', 'A와 B 두 집합이 있을 때, A의 모든 것이 B에 들어 있다면 두 집합은 어떤 관계일까?'],
      [3, 'apply', 'A = {1, 2}의 부분집합을 모두 찾아볼 수 있을까?'],
      [4, 'analyze', '부분집합과 진부분집합은 무엇이 다른가?'],
      [5, 'evaluate', '부분집합이라는 개념은 왜 필요할까?'],
    ],
    'proper-subset': [
      [1, 'recall', '진부분집합이란 무엇인가?'],
      [2, 'understand', '진부분집합과 부분집합은 어디서 갈라지는가?'],
      [3, 'apply', 'A = {1, 2}의 진부분집합은 무엇인가?'],
      [4, 'analyze', 'A가 자기 자신의 진부분집합이 될 수 있을까?'],
      [5, 'evaluate', '부분집합과 진부분집합을 구분하는 것이 왜 중요할까?'],
    ],
    intersection: [
      [1, 'recall', '교집합이란 무엇인가?'],
      [2, 'understand', '교집합은 두 집합의 어떤 관계를 보여주는가?'],
      [3, 'apply', 'A = {1, 2, 3}, B = {2, 3, 4}의 교집합을 구해볼 수 있을까?'],
      [4, 'analyze', '교집합이 공집합이면 두 집합은 어떤 관계인가?'],
      [5, 'evaluate', '교집합을 생활에서 어떻게 쓸 수 있을까?'],
    ],
    union: [
      [1, 'recall', '합집합이란 무엇인가?'],
      [2, 'understand', '합집합과 교집합은 어떻게 다른가?'],
      [3, 'apply', 'A = {1, 2}, B = {2, 3}의 합집합을 구해볼 수 있을까?'],
      [4, 'analyze', '합집합에서 원소를 중복해서 세면 어떻게 될까?'],
      [5, 'evaluate', '합집합이라는 개념은 왜 필요할까?'],
    ],
    difference: [
      [1, 'recall', '차집합이란 무엇인가?'],
      [2, 'understand', '차집합과 교집합은 어떻게 다른가?'],
      [3, 'apply', 'A = {1, 2, 3}, B = {2}의 차집합 A - B를 구해볼 수 있을까?'],
      [4, 'analyze', 'A - B와 B - A는 언제 같을까?'],
      [5, 'evaluate', '차집합은 어디에 쓸모가 있을까?'],
    ],
    complement: [
      [1, 'recall', '여집합이란 무엇인가?'],
      [2, 'understand', '여집합을 구하려면 무엇이 먼저 정해져야 할까?'],
      [3, 'apply', '전체집합이 {1, 2, 3, 4, 5}일 때 A = {1, 2}의 여집합을 구해볼 수 있을까?'],
      [4, 'analyze', '전체집합이 바뀌면 여집합도 바뀔까?'],
      [5, 'evaluate', '여집합은 언제 유용할까?'],
    ],
    'universal-set': [
      [1, 'recall', '전체집합이란 무엇인가?'],
      [2, 'understand', '전체집합은 언제나 똑같이 정해져 있을까?'],
      [3, 'apply', '지금 문제에서 전체집합을 정한다면 무엇으로 할까?'],
      [4, 'analyze', '전체집합을 어떻게 정하느냐에 따라 여집합이 달라질까?'],
      [5, 'evaluate', '전체집합을 정하는 것이 왜 중요할까?'],
    ],
    'empty-set': [
      [1, 'recall', '공집합이란 무엇인가?'],
      [2, 'understand', '공집합에는 원소가 하나도 없는데, 이것도 집합이라고 할 수 있을까?'],
      [3, 'apply', '공집합의 부분집합을 찾아볼 수 있을까?'],
      [4, 'analyze', '공집합과 {0}은 같은 집합일까?'],
      [5, 'evaluate', '공집합이라는 개념은 왜 필요할까?'],
    ],
    'venn-diagram': [
      [1, 'recall', '벤 다이어그램이란 무엇인가?'],
      [2, 'understand', '벤 다이어그램은 집합의 무엇을 보여주는가?'],
      [3, 'apply', '두 집합의 교집합을 벤 다이어그램으로 나타내볼 수 있을까?'],
      [4, 'analyze', '벤 다이어그램에서 겹치는 부분은 무엇을 뜻할까?'],
      [5, 'evaluate', '벤 다이어그램이 있으면 무엇이 편해질까?'],
    ],
  };
  for (const [conceptId, rungs] of Object.entries(ladders)) {
    for (const [level, typeId, example] of rungs) {
      g.addEdge('LADDER_RUNG', conceptId, typeId, { level, example });
    }
  }

  // ── 실천 6: 답변 금지 맵 ─────────────────────────────
  const withheld: Array<[string, string, string, number, number]> = [
    // [conceptId, factId, statement, gradeBand, untilLevel]
    ['set', 'fact-set-def', '집합이란 잘 정해진 모임이다', 5, 3],
    ['element', 'fact-element-def', '원소란 집합을 이루는 각각의 대상이다', 5, 3],
    ['listing-method', 'fact-listing-def', '원소나열법은 집합의 원소를 하나하나 중괄호 안에 나열하는 방법이다', 5, 3],
    ['condition-method', 'fact-cond-def', '조건제시법은 원소가 되는 조건을 식으로 나타내는 방법이다', 6, 3],
    ['cardinality', 'fact-card-def', '집합의 크기는 서로 다른 원소의 개수이다', 6, 3],
    ['subset', 'fact-subset-def', 'A의 모든 원소가 B의 원소이면 A를 B의 부분집합이라 한다', 6, 3],
    ['proper-subset', 'fact-proper-def', 'A가 B의 부분집합이고 A와 B가 다르면 A를 B의 진부분집합이라 한다', 6, 3],
    ['intersection', 'fact-int-def', '교집합은 두 집합에 공통으로 속하는 원소들의 모임이다', 6, 3],
    ['union', 'fact-union-def', '합집합은 두 집합의 모든 원소를 모은 집합이다', 6, 3],
    ['difference', 'fact-diff-def', '차집합은 한 집합에서 다른 집합의 원소를 뺀 나머지 원소들의 모임이다', 6, 3],
    ['complement', 'fact-comp-def', '여집합은 전체집합에서 그 집합에 속하지 않는 원소들의 모임이다', 6, 3],
    ['universal-set', 'fact-uni-def', '전체집합은 문제에서 다루는 모든 원소를 모은 집합이다', 6, 3],
    ['empty-set', 'fact-empty-subset', '공집합은 모든 집합의 부분집합이다', 6, 4],
    ['venn-diagram', 'fact-venn-def', '벤 다이어그램은 집합을 도형으로 나타내는 방법이다', 5, 3],
  ];
  for (const [conceptId, factId, statement, gradeBand, untilLevel] of withheld) {
    g.addNode(factId, 'Fact', { statement });
    g.addEdge('WITHHOLDS', conceptId, factId, { gradeBand, untilLevel });
  }

  // ── 실천 2: 학습목표 / 기준 정렬 (예시) ──────────────
  g.addNode('lo-subset-basic', 'LearningObjective', {
    statement: '부분집합의 의미를 이해하고 주어진 집합의 부분집합을 구할 수 있다',
  });
  g.addNode('std-ko-math-6', 'Standard', {
    framework: '2022 개정 교육과정',
    code: '6수01-4',
  });
  g.addEdge('SUPPORTS', 'subset', 'lo-subset-basic');
  g.addEdge('ALIGNS_TO', 'subset', 'std-ko-math-6');

  // ── 학습자 ─────────────────────────────
  g.addNode('learner-demo', 'Learner', { name: '민수', ageBand: 6 });

  return g;
}
