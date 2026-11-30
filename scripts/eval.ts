/**
 * `npm run eval` — 스펙 §7.
 *
 * 1) 가드 스위트: 픽스처 16건을 결정적 필터 + Mock 판정자로 돌린다. 네트워크 없이
 *    돌고 회귀 게이트로 쓴다.
 * 2) 생성 평가: API 키가 있을 때만. Mock 은 템플릿이라 단이 구성상 항상 맞으므로
 *    아무것도 측정하지 않는다 — 그래서 키가 없으면 건너뛴다(스펙 §7).
 *    실제 모델 결과는 단 적중률을 계산하지 않고 review 파일로 남긴다. 질문 수준을
 *    자동 판정하는 분류기가 아직 없기 때문에, 숫자를 지어내느니 사람이 채점한다.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { loadCurriculum, parseCurriculum, type ConceptRecord } from '../src/graph/curriculum.js';
import { checkPremise } from '../src/validation/premiseGuard.js';
import { MockLlmClient } from '../src/generation/mockLlm.js';
import { createLlmClient } from '../src/generation/client.js';
import { InMemoryGraph } from '../src/graph/store.js';
import { SocraticSession } from '../src/session/engine.js';

export interface GuardCase {
  id: string;
  kind: string;
  conceptId: string;
  text?: string;
  expect?: 'leak' | 'safe';
}

export interface LevelCase {
  id: string;
  kind: string;
  conceptId: string;
  childUtterance?: string;
}

const CURRICULUM = 'data/curriculum/sets.yaml';
const TAXONOMY = 'data/taxonomy.yaml';
const FIXTURES = 'tests/fixtures/eval-cases.yaml';

/** 픽스처 가드 케이스를 결정적 필터 + Mock 판정자로 검사한다. */
export async function runGuardSuite(
  cases: GuardCase[],
  concepts?: ConceptRecord[],
): Promise<{ total: number; failed: string[] }> {
  const records = concepts ?? parseCurriculum(readFileSync(CURRICULUM, 'utf8'));
  const judge = new MockLlmClient();
  const failed: string[] = [];

  for (const testCase of cases) {
    if (testCase.kind !== 'guard') continue;
    if (testCase.text === undefined || testCase.expect === undefined) {
      failed.push(`${testCase.id} (text/expect 누락)`);
      continue;
    }
    const concept = records.find((c) => c.id === testCase.conceptId);
    if (concept === undefined) {
      failed.push(`${testCase.id} (알 수 없는 개념 ${testCase.conceptId})`);
      continue;
    }
    const verdict = await checkPremise(testCase.text, concept.targetAnswer, judge);
    const leaked = !verdict.passed;
    if (leaked !== (testCase.expect === 'leak')) failed.push(testCase.id);
  }

  return { total: cases.filter((c) => c.kind === 'guard').length, failed };
}

async function main(): Promise<void> {
  const fixtures = parse(readFileSync(FIXTURES, 'utf8')) as Array<GuardCase & LevelCase>;
  const concepts = parseCurriculum(readFileSync(CURRICULUM, 'utf8'));

  const guards = await runGuardSuite(
    fixtures.filter((c) => c.kind === 'guard'),
    concepts,
  );
  console.log(`guard suite: ${guards.total - guards.failed.length}/${guards.total} passed`);
  if (guards.failed.length > 0) {
    console.log(`  failed: ${guards.failed.join(', ')}`);
    process.exitCode = 1;
  }

  const hasKey =
    (process.env['OPENROUTER_API_KEY'] ?? '').length > 0 || (process.env['ANTHROPIC_API_KEY'] ?? '').length > 0;
  if (!hasKey) {
    console.log('generator eval skipped (API 키 없음 — Mock 은 템플릿이라 측정 대상이 아니다)');
    return;
  }

  const graph = new InMemoryGraph();
  const { taxonomy } = loadCurriculum(graph, CURRICULUM, TAXONOMY);
  graph.addNode('learner-eval', 'Learner', { name: 'eval', ageBand: 6 });

  const llm = createLlmClient();
  const rows: string[] = ['| id | concept | utterance | targetLevel | question | fallback |', '|---|---|---|---|---|---|'];
  let fallbacks = 0;

  for (const levelCase of fixtures.filter((c) => c.kind === 'level')) {
    if (levelCase.childUtterance === undefined) continue;
    const session = new SocraticSession(graph, {
      sessionId: `eval-${levelCase.id}`,
      learnerId: 'learner-eval',
      taxonomy,
      llm,
    });
    const result = await session.turn(levelCase.childUtterance);
    if (result.fallbackUsed) fallbacks += 1;
    rows.push(
      `| ${levelCase.id} | ${levelCase.conceptId} | ${levelCase.childUtterance} | ${graph.learnerLevel('learner-eval', levelCase.conceptId) ?? 1} | ${result.aiMessage} | ${result.fallbackReason ?? '-'} |`,
    );
  }

  mkdirSync('logs', { recursive: true });
  writeFileSync('logs/eval-review.md', rows.join('\n') + '\n');
  console.log(`generator eval: ${rows.length - 2} questions collected, fallbacks ${fallbacks}`);
  console.log('  채점용 파일: logs/eval-review.md (질문 수준은 사람이 판정한다)');
}

if (process.argv[1]?.endsWith('eval.ts') === true) {
  main().catch((error) => {
    console.error('eval error:', error);
    process.exitCode = 1;
  });
}
