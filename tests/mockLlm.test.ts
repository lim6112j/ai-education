import { describe, expect, it } from 'vitest';
import { MockLlmClient, templateQuestion } from '../src/generation/mockLlm.js';
import { buildTurnContext } from '../src/retrieval/context.js';
import { buildTestGraph } from './helpers.js';
import type { GenerationContext } from '../src/generation/llm.js';

const { graph, taxonomy } = buildTestGraph();
const context = buildTurnContext(graph, 'subset', 'learner-demo', taxonomy);

function ctx(targetLevel: number): GenerationContext {
  return {
    context,
    turn: 1,
    childUtterance: '부분집합이 뭐야?',
    childClassification: { type: '회상', level: 1 },
    targetLevel,
    scaffoldMove: '모범 제시',
  };
}

describe('레벨별 템플릿 질문 (스펙 §5.8)', () => {
  it('질문 하나만 담는다 (물음표 정확히 1개)', () => {
    const q = templateQuestion('부분집합', 4);
    expect((q.match(/[?？]/g) ?? []).length).toBe(1);
    expect(q).toContain('부분집합');
  });

  it('5개 레벨이 서로 다르고 비어 있지 않다', () => {
    const all = [1, 2, 3, 4, 5].map((l) => templateQuestion('집합', l));
    expect(new Set(all).size).toBe(5);
    expect(all.every((q) => q.trim().length > 0)).toBe(true);
  });

  it('범위를 벗어난 단은 5로 클램프한다', () => {
    expect(templateQuestion('집합', 9)).toBe(templateQuestion('집합', 5));
  });
});

describe('MockLlmClient', () => {
  it('목표 단의 템플릿을 돌려준다', async () => {
    const turn = await new MockLlmClient().generateQuestion(ctx(3));
    expect(turn.question).toBe(templateQuestion('부분집합', 3, 1));
  });

  it('레벨 2 템플릿이 개념명+조사로 6자를 겹치지 않는다 (오탐 방지)', async () => {
    const target = 'A가 B의 부분집합이면서 A와 B가 다르면 A는 B의 진부분집합이다';
    const verdict = await new MockLlmClient().judge(target, templateQuestion('진부분집합', 2));
    expect(verdict.leaks).toBe(false);
  });

  it('판정 stub 은 target_answer 와 6자 이상 겹치면 누출로 본다', async () => {
    const client = new MockLlmClient();
    const leak = await client.judge('공집합은 모든 집합의 부분집합이다', '공집합도 모든 집합의 부분집합일까?');
    expect(leak.leaks).toBe(true);
    const safe = await client.judge('공집합은 모든 집합의 부분집합이다', '원소가 하나도 없는 집합을 만들어 볼까?');
    expect(safe.leaks).toBe(false);
    expect(safe.onTopic).toBe(true);
  });
});
