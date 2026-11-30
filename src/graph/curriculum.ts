/**
 * 커리큘럼 개념 인덱스 로더. 스펙 §5.1.
 *
 * 온톨로지는 "질문 좌표계"로 축소되었다: 개념 + 학년대 + 별칭 + target_answer 1줄.
 * 선수관계·오개념·질문 사다리는 데이터에서 사라졌다(스펙 §5.9).
 *
 * target_answer 는 그 개념에서 AI 가 절대 말하면 안 되는 **한 문장**이며,
 * 비어 있으면 로드를 거부한다 — 빈 값으로 통과하면 전제 탐지기가 모든 질문을
 * 통과시키기 때문이다(스펙 §6(a)).
 */

import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import type { InMemoryGraph } from './store.js';

export interface ConceptRecord {
  readonly id: string;
  readonly name: string;
  readonly grade: number;
  readonly aliases: string[];
  readonly targetAnswer: string;
}

export interface TaxonomyRecord {
  readonly questionTypes: Array<{ id: string; name: string; level: number }>;
  readonly strategies: Array<{ id: string; name: string }>;
}

function fail(message: string): never {
  throw new Error(message);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function nonEmptyString(value: unknown, what: string): string {
  const s = typeof value === 'string' ? value.trim() : '';
  if (s.length === 0) fail(`${what} 가 비어 있다`);
  return s;
}

/** YAML 텍스트 → 개념 레코드. 형식 위반은 즉시 예외. */
export function parseCurriculum(text: string): ConceptRecord[] {
  const doc = asRecord(parseYaml(text));
  const rawConcepts = doc['concepts'];
  if (!Array.isArray(rawConcepts)) fail('curriculum: `concepts` 배열이 없다');

  return rawConcepts.map((raw, index) => {
    const c = asRecord(raw);
    const id = nonEmptyString(c['id'], `curriculum[${index}]: id`);
    const name = nonEmptyString(c['name'], `curriculum[${id}]: name`);
    const grade = c['grade'];
    if (typeof grade !== 'number' || !Number.isInteger(grade) || grade < 1 || grade > 12) {
      fail(`curriculum[${id}]: grade 가 1~12 정수가 아니다`);
    }
    const rawAliases = c['aliases'];
    const aliases = Array.isArray(rawAliases)
      ? rawAliases.filter((a): a is string => typeof a === 'string').map((a) => a.trim()).filter((a) => a.length > 0)
      : [];
    const targetAnswer = nonEmptyString(c['target_answer'], `curriculum[${id}]: target_answer`);

    return { id, name, grade, aliases, targetAnswer };
  });
}

/** YAML 텍스트 → 전역 분류체계 (질문 유형 5단 + 소크라테스 전략 6종). */
export function parseTaxonomy(text: string): TaxonomyRecord {
  const doc = asRecord(parseYaml(text));

  const rawTypes = doc['question_types'];
  if (!Array.isArray(rawTypes)) fail('taxonomy: `question_types` 배열이 없다');
  const questionTypes = rawTypes.map((raw, index) => {
    const t = asRecord(raw);
    const id = nonEmptyString(t['id'], `taxonomy.question_types[${index}]: id`);
    const name = nonEmptyString(t['name'], `taxonomy.question_types[${id}]: name`);
    const level = t['level'];
    if (typeof level !== 'number' || !Number.isInteger(level)) {
      fail(`taxonomy.question_types[${id}]: level 이 정수가 아니다`);
    }
    return { id, name, level };
  });

  const rawStrategies = doc['strategies'];
  if (!Array.isArray(rawStrategies)) fail('taxonomy: `strategies` 배열이 없다');
  const strategies = rawStrategies.map((raw, index) => {
    const s = asRecord(raw);
    const id = nonEmptyString(s['id'], `taxonomy.strategies[${index}]: id`);
    const name = nonEmptyString(s['name'], `taxonomy.strategies[${id}]: name`);
    return { id, name };
  });

  return { questionTypes, strategies };
}

/** 파일에서 읽어 그래프에 적재한다. Concept / QuestionType / SocraticStrategy 노드만 만든다. */
export function loadCurriculum(
  graph: InMemoryGraph,
  curriculumPath: string,
  taxonomyPath: string,
): { concepts: ConceptRecord[]; taxonomy: TaxonomyRecord } {
  const concepts = parseCurriculum(readFileSync(curriculumPath, 'utf8'));
  const taxonomy = parseTaxonomy(readFileSync(taxonomyPath, 'utf8'));

  for (const c of concepts) {
    graph.addNode(c.id, 'Concept', {
      name: c.name,
      gradeBand: c.grade,
      aliases: c.aliases,
      targetAnswer: c.targetAnswer,
    });
  }
  for (const t of taxonomy.questionTypes) {
    graph.addNode(t.id, 'QuestionType', { name: t.name, level: t.level });
  }
  for (const s of taxonomy.strategies) {
    graph.addNode(s.id, 'SocraticStrategy', { name: s.name });
  }

  return { concepts, taxonomy };
}
