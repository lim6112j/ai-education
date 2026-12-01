import { describe, expect, it } from 'vitest';
import { SocraticSession } from '../src/session/engine.js';
import { InMemoryLogger } from '../src/session/classifier.js';
import { MockLlmClient, templateQuestion } from '../src/generation/mockLlm.js';
import type { GenerationContext, GeneratedTurn, LlmClient } from '../src/generation/llm.js';
import type { JudgeVerdict } from '../src/validation/premiseGuard.js';
import { buildTestGraph } from './helpers.js';

const NOW = () => '2026-11-30T00:00:00Z';
const FORBIDDEN = /맞아|맞습니다|틀렸|틀려|정답/;

function session(llm: LlmClient = new MockLlmClient()) {
  const { graph, taxonomy } = buildTestGraph();
  const logger = new InMemoryLogger();
  return {
    graph,
    logger,
    s: new SocraticSession(graph, {
      sessionId: 'test', learnerId: 'learner-demo', taxonomy, llm, logger, now: NOW,
    }),
  };
}

/** 생성은 정상, 판정만 실패하는 클라이언트 */
const judgeThrows: LlmClient = {
  name: 'judge-throws',
  generateQuestion: async (): Promise<GeneratedTurn> => ({ question: '원소를 하나씩 짚어 볼까?' }),
  judge: async (): Promise<JudgeVerdict> => {
    throw new Error('timeout');
  },
};

describe('코치 파이프라인 (스펙 §5.3)', () => {
  it('개념이 없는 발화는 확인 질문으로 끝나고 학습자 모델을 건드리지 않는다', async () => {
    const { s, logger, graph } = session();
    const r = await s.turn('왜 그런 거야?');

    expect(r.conceptId).toBeNull();
    expect(r.fallbackReason).toBe('unresolved');
    expect((r.aiMessage.match(/[?？]/g) ?? []).length).toBe(1);
    expect(logger.records()).toHaveLength(1);
    expect(graph.learnerLevels('learner-demo')).toEqual({});
  });

  it('정상 턴은 가드를 통과하고 target_answer를 로그에 남긴다', async () => {
    const { s, logger } = session();
    const r = await s.turn('부분집합이 뭐야?');

    expect(r.premisePassed).toBe(true);
    expect(r.scopePassed).toBe(true);
    expect((r.aiMessage.match(/[?？]/g) ?? []).length).toBe(1);
    expect(logger.records()[0]?.targetAnswer).toBe('A의 모든 원소가 B의 원소이면 A는 B의 부분집합이다');
  });

  it('판정자가 죽으면 fail-closed 로 템플릿 폴백을 낸다', async () => {
    const { s, logger } = session(judgeThrows);
    const r = await s.turn('부분집합이 뭐야?');

    expect(r.fallbackUsed).toBe(true);
    expect(r.fallbackReason).toBe('judge_unavailable');
    expect(r.aiMessage).toContain('부분집합');
    expect(r.aiMessage).not.toBe('원소를 하나씩 짚어 볼까?');
    expect(logger.records()[0]?.premiseCheck?.judgeError).toContain('timeout');
  });

  it('생성 실패 사유를 로그에 남긴다 (진단 가능성)', async () => {
    const failing: LlmClient = {
      name: 'always-fails',
      generateQuestion: async () => {
        throw new Error('OpenRouter truncated before emitting a question');
      },
      judge: async () => ({ leaks: false, reason: '', quotedSpan: '', onTopic: true }),
    };
    const { s, logger } = session(failing);
    await s.turn('부분집합이 뭐야?');
    expect(logger.records()[0]?.generationError).toMatch(/truncated/);
  });

  it('질문이 아닌 발화는 단을 올리지 않고 질문 형식을 보여준다', async () => {
    const { s, graph } = session();
    const r = await s.turn('부분집합은 몰라');
    expect(graph.learnerLevel('learner-demo', 'subset')).toBeUndefined();
    expect(r.aiMessage).toMatch(/물어보면|바꿔 말해/);
    expect((r.aiMessage.match(/[?？]/g) ?? []).length).toBe(1);
  });

  it('생성이 계속 실패해도 같은 질문을 반복하지 않는다', async () => {
    const failing: LlmClient = {
      name: 'always-fails',
      generateQuestion: async () => {
        throw new Error('boom');
      },
      judge: async () => ({ leaks: false, reason: '', quotedSpan: '', onTopic: true }),
    };
    const { s } = session(failing);
    const messages: string[] = [];
    for (let i = 0; i < 4; i++) messages.push((await s.turn('몰라')).aiMessage);
    expect(new Set(messages).size).toBeGreaterThan(1);
  });

  it('한 번의 "왜" 질문으로 학습자 단이 꼭대기로 뛰지 않는다', async () => {
    const { s, graph } = session();
    await s.turn('부분집합이 왜 필요해?');
    expect(graph.learnerLevel('learner-demo', 'subset') ?? 1).toBeLessThanOrEqual(2);
  });

  it('정체는 사건이다 — 한 번 발생하면 다음 턴에 반복되지 않는다', async () => {
    const { s } = session();
    const flags: boolean[] = [];
    for (let i = 0; i < 5; i++) flags.push((await s.turn('집합이 뭐야?')).stagnationDetected);
    expect(flags.filter(Boolean)).toHaveLength(1);
  });

  it('스캐폴딩 무브가 순환하고, 정체 턴에서는 메타인지 코칭이다', async () => {
    const { s } = session();
    const first = await s.turn('부분집합이 뭐야?');
    const second = await s.turn('부분집합에 대해 궁금한 게 생겼어?');
    const third = await s.turn('부분집합을 어떻게 찾아?');

    expect([first.scaffoldMove, second.scaffoldMove, third.scaffoldMove]).toEqual([
      '모범 제시', '변형 유도', '메타인지 코칭',
    ]);

    const { s: stagnant } = session();
    await stagnant.turn('부분집합이 뭐야?');
    await stagnant.turn('부분집합이 뭐야?');
    const stuck = await stagnant.turn('부분집합이 뭐야?');
    expect(stuck.stagnationDetected).toBe(true);
    expect(stuck.scaffoldMove).toBe('메타인지 코칭');
  });

  it('아이의 이의 제기에는 판정 없이 검증만 요구한다', async () => {
    const { s, logger } = session();
    const r = await s.turn('선생님 그거 틀린 것 같은데요');

    expect(r.challengeRaised).toBe(true);
    expect(r.aiMessage).not.toMatch(FORBIDDEN);
    expect(logger.records()[0]?.challenge.raised).toBe(true);
  });

  it('개념명이 겹치는 질문을 도달로 오판하지 않는다', async () => {
    const { s } = session();
    const r = await s.turn('A가 B의 부분집합이면 B도 A의 부분집합이야?');
    expect(r.childReachedTarget).toBe(false);
  });

  it('아이가 target_answer에 도달하면 확인하지 않고 메타 질문을 낸다', async () => {
    const { s, logger } = session();
    // 개념 해석은 최장 매칭이라(스펙 §5.3) 개념명이 두 개 겹치는 발화는 쓰지 않는다.
    const r = await s.turn('A의 모든 원소가 B에 있으면 A는 B의 부분집합이지!');

    expect(r.childReachedTarget).toBe(true);
    expect(r.aiMessage).not.toMatch(FORBIDDEN);
    expect(logger.records()[0]?.childReachedTarget).toBe(true);
  });
});
