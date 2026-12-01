/**
 * CLI 데모: 집합 도메인으로 소크라테스 세션을 실행한다.
 *   npm run demo            # 대화형
 *   npm run demo -- --script  # 사전 정의 시나리오
 */

import * as readline from 'node:readline';
import { appendFileSync, mkdirSync } from 'node:fs';
import { InMemoryGraph } from './graph/store.js';
import { loadCurriculum } from './graph/curriculum.js';
import { SocraticSession } from './session/engine.js';
import { JsonLinesLogger } from './session/classifier.js';
import { createLlmClient } from './generation/client.js';

const SCRIPTED_CHILD_TURNS = [
  '부분집합이 뭐야?',
  'A가 B의 부분집합이면 B도 A의 부분집합이야?',
  '진부분집합은 뭐가 다른 거야?',
  'A = {1, 2}의 진부분집합을 찾아줘',
  '공집합도 부분집합이야?',
  '왜 부분집합을 배워야 해?',
];

async function main(): Promise<void> {
  const scriptMode = process.argv.includes('--script');
  const graph = new InMemoryGraph();
  const { taxonomy } = loadCurriculum(graph, 'data/curriculum/sets.yaml', 'data/taxonomy.yaml');
  graph.addNode('learner-demo', 'Learner', { name: '민수', ageBand: 6 });

  const llm = createLlmClient();
  mkdirSync('logs', { recursive: true });
  const logger = new JsonLinesLogger((line) => {
    try {
      appendFileSync('logs/session.jsonl', line + '\n');
    } catch {
      // 로그 쓰기 실패가 세션을 막지 않는다
    }
  });

  const session = new SocraticSession(graph, {
    sessionId: `cli-${Date.now()}`,
    learnerId: 'learner-demo',
    taxonomy,
    llm,
    logger,
  });

  console.log('=== 소크라테스 질문 코치 데모 (주제: 수학의 집합) ===');
  console.log(`LLM 클라이언트: ${llm.name}`);
  console.log('아이의 발화를 입력하세요. 종료: quit\n');

  if (scriptMode) {
    for (const utterance of SCRIPTED_CHILD_TURNS) await runTurn(session, utterance);
    reportSession(logger);
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (): void => {
    rl.question('아이> ', async (answer) => {
      const trimmed = answer.trim();
      if (trimmed === 'quit' || trimmed === 'exit') {
        rl.close();
        reportSession(logger);
        return;
      }
      if (trimmed.length > 0) await runTurn(session, trimmed);
      ask();
    });
  };
  ask();
}

/** 폴백이 많으면 사용자가 보는 것은 모델의 질문이 아니라 템플릿이다 — 그 사실을 알린다. */
function reportSession(logger: JsonLinesLogger): void {
  const records = logger.records();
  const fallbacks = records.filter((r) => r.fallbackUsed);
  const reasons = [...new Set(fallbacks.map((r) => r.fallbackReason ?? '?'))];
  console.log(`\n세션 요약: ${records.length}턴, 폴백 ${fallbacks.length}건${reasons.length > 0 ? ` (${reasons.join(', ')})` : ''}`);
  if (fallbacks.length > 0) {
    const last = fallbacks.at(-1)?.generationError;
    if (last) console.log(`  마지막 생성 실패 사유: ${last}`);
  }
}

async function runTurn(session: SocraticSession, utterance: string): Promise<void> {
  console.log(`아이> ${utterance}`);
  const result = await session.turn(utterance);
  console.log(`AI(${result.scaffoldMove ?? '개념 확인'})> ${result.aiMessage}`);
  const flags = [
    result.premisePassed ? 'premise:OK' : 'premise:FAIL',
    result.scopePassed ? 'scope:OK' : 'scope:FAIL',
    result.fallbackUsed ? `fallback:${result.fallbackReason ?? '-'}` : null,
    result.challengeRaised ? 'challenge' : null,
    result.childReachedTarget ? 'reached' : null,
    result.stagnationDetected ? 'stagnation' : null,
  ].filter(Boolean);
  console.log(`  [${result.conceptId ?? '?'}] ${flags.join(' | ')}\n`);
}

main().catch((error) => {
  console.error('demo error:', error);
  process.exitCode = 1;
});
