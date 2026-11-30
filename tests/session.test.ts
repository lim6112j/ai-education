import { describe, expect, it } from 'vitest';
import { buildSeedGraph } from '../src/graph/seed.js';
import { SocraticSession } from '../src/session/engine.js';
import { InMemoryLogger } from '../src/session/classifier.js';
import { MockLlmClient } from '../src/generation/mockLlm.js';
import type { GeneratedQuestion } from '../src/generation/llm.js';

/** 테스트용 결정적 시계 */
const fixedNow = () => '2026-11-29T00:00:00Z';

function newSession(logger = new InMemoryLogger()): SocraticSession {
  return new SocraticSession(buildSeedGraph(), {
    sessionId: 'test-session',
    learnerId: 'learner-demo',
    llm: new MockLlmClient(),
    logger,
    now: fixedNow,
  });
}

describe('세션 엔진 E2E (실천 17/21/26)', () => {
  it('선수개념 미충족이면 선수개념으로 격하한다', async () => {
    const session = newSession();
    const r = await session.turn('부분집합이 뭐야?');
    // subset 의 선수개념 set 이 레벨 1 → set 으로 리다이렉트
    expect(r.redirectedToPrerequisite).toBe('set');
    expect(r.conceptId).toBe('set');
  });

  it('AI 응답은 항상 질문이며 답변 누출 검증을 통과한다', async () => {
    const session = newSession();
    for (const utterance of [
      '부분집합이 뭐야?',
      'A가 B의 부분집합이면 B도 A의 부분집합이야?',
      '진부분집합은 뭐가 다른 거야?',
      'A = {1, 2}의 진부분집합을 찾아줘',
    ]) {
      const r = await session.turn(utterance);
      expect(r.leakCheckPassed).toBe(true);
      expect(r.faithfulnessPassed).toBe(true);
      expect(r.aiMessage.trim().endsWith('?')).toBe(true);
    }
  });

  it('모든 턴이 구조화 로그로 기록된다', async () => {
    const logger = new InMemoryLogger();
    const session = newSession(logger);
    await session.turn('부분집합이 뭐야?');
    await session.turn('진부분집합은 뭐가 다른 거야?');

    const records = logger.records();
    expect(records.length).toBe(2);
    expect(records[0]?.sessionId).toBe('test-session');
    expect(records[0]?.retrievedNodeIds.length).toBeGreaterThan(0);
    expect(records[0]?.leakCheck.attempts).toBeGreaterThanOrEqual(1);
    expect(records[1]?.turn).toBe(2);
  });

  it('학습자 모델이 발화 분류에 따라 갱신된다', async () => {
    const g = buildSeedGraph();
    const session = new SocraticSession(g, {
      sessionId: 's',
      learnerId: 'learner-demo',
      llm: new MockLlmClient(),
      logger: new InMemoryLogger(),
      now: fixedNow,
    });
    await session.turn('A가 B의 부분집합이면 B도 A의 부분집합이야?');
    // set 개념에서 이해(2) 단계로 분류되어 갱신
    expect(g.learnerLevel('learner-demo', 'set')).toBe(2);
  });

  it('누출하는 LLM 출력은 차단되고 폴백 질문이 사용된다', async () => {
    const leaking: MockLlmClient = new MockLlmClient();
    // 의도적으로 금지 사실을 서술하는 출력을 내도록 오버라이드
    leaking.generateQuestion = async (): Promise<GeneratedQuestion> => ({
      studentQuestionClassification: { type: '이해', level: 2 },
      scaffoldMove: '모범 제시',
      nextQuestion: '집합이란 잘 정해진 모임이기 때문이에요',
      citedNodeIds: ['subset', 'understand'],
    });

    const session = new SocraticSession(buildSeedGraph(), {
      sessionId: 'leak-test',
      learnerId: 'learner-demo',
      llm: leaking,
      logger: new InMemoryLogger(),
      now: fixedNow,
    });

    const r = await session.turn('부분집합이 뭐야?');
    // 리다이렉트되어 set 개념에서 처리되며, 누출 차단 후 폴백 질문이 나간다
    expect(r.conceptId).toBe('set');
    expect(r.aiMessage).not.toContain('잘 정해진 모임');
    expect(r.fallbackUsed).toBe(true);
    expect(r.leakCheckPassed).toBe(true);
  });
});
