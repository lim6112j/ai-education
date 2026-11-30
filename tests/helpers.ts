/** 테스트 전용: 실제 YAML 인덱스를 로드한다 (픽스처 파일이 아니라 data/ 를 쓴다). */
import { InMemoryGraph } from '../src/graph/store.js';
import { loadCurriculum, type ConceptRecord, type TaxonomyRecord } from '../src/graph/curriculum.js';

export interface TestGraph {
  graph: InMemoryGraph;
  concepts: ConceptRecord[];
  taxonomy: TaxonomyRecord;
}

export function buildTestGraph(): TestGraph {
  const graph = new InMemoryGraph();
  const { concepts, taxonomy } = loadCurriculum(graph, 'data/curriculum/sets.yaml', 'data/taxonomy.yaml');
  // 학습자 identity 는 커리큘럼 데이터가 아니라 세션 계층의 몫이다(별도 계획). 테스트는 최소 하나를 만든다.
  graph.addNode('learner-demo', 'Learner', { name: '민수', ageBand: 6 });
  return { graph, concepts, taxonomy };
}
