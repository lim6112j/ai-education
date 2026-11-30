/**
 * CLI 데모: 집합 도메인으로 소크라테스 세션을 실행한다.
 * 사용법:
 *   npm run demo                 # 대화형
 *   npm run demo -- --script     # 사전 정의 시나리오 (비대화형)
 */

import * as readline from 'node:readline';
import { appendFileSync } from 'node:fs';
import { buildSeedGraph } from './graph/seed.js';
import { conceptName } from './session/engine.js';
import { createLlmClient } from './generation/openrouter.js';
import { SocraticSession } from './session/engine.js';
import { JsonLinesLogger } from './session/classifier.js';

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
  const graph = buildSeedGraph();
  const llm = createLlmClient();

  const logFile = 'logs/session.jsonl';
  const logger = new JsonLinesLogger((line) => {
    try {
      appendFileSync(logFile, line + '\n');
    } catch {
      // 로그 파일 쓰기 실패는 세션을 막지 않는다
    }
  });

  const session = new SocraticSession(graph, {
    sessionId: `cli-${Date.now()}`,
    learnerId: 'learner-demo',
    llm,
    logger,
  });

  console.log('=== 소크라테스 질문 코치 데모 (주제: 수학의 집합) ===');
  console.log(`LLM 클라이언트: ${llm.name}`);
  console.log('아이의 발화를 입력하세요. 종료: quit\n');

  if (scriptMode) {
    for (const utterance of SCRIPTED_CHILD_TURNS) {
      await runTurn(session, utterance);
    }
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = (): void => {
    rl.question('아이> ', async (answer) => {
      const trimmed = answer.trim();
      if (trimmed === 'quit' || trimmed === 'exit') {
        rl.close();
        return;
      }
      if (trimmed.length > 0) await runTurn(session, trimmed);
      ask();
    });
  };
  ask();
}

async function runTurn(session: SocraticSession, utterance: string): Promise<void> {
  console.log(`아이> ${utterance}`);
  const result = await session.turn(utterance);
  console.log(`AI(${result.scaffoldMove})> ${result.aiMessage}`);
  const flags = [
    result.leakCheckPassed ? 'leak:OK' : 'leak:FAIL',
    result.faithfulnessPassed ? 'faith:OK' : 'faith:FAIL',
    result.fallbackUsed ? 'fallback' : null,
    result.redirectedToPrerequisite ? `redirect→${result.redirectedToPrerequisite}` : null,
    result.stagnationDetected ? 'stagnation' : null,
  ].filter(Boolean);
  console.log(`  [${result.conceptId}] ${flags.join(' | ')}\n`);
}

main().catch((err) => {
  console.error('demo error:', err);
  process.exitCode = 1;
});
