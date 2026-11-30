import { describe, expect, it, vi } from 'vitest';
import { checkPremise, type Judge, type JudgeVerdict } from '../src/validation/premiseGuard.js';

const TARGET = '공집합은 모든 집합의 부분집합이다';

function judgeWith(verdict: JudgeVerdict): Judge & { calls: ReturnType<typeof vi.fn> } {
  const calls = vi.fn(async () => verdict);
  return { calls, judge: calls };
}

const CLEAN: JudgeVerdict = { leaks: false, reason: '', quotedSpan: '', onTopic: true };
const LEAK: JudgeVerdict = { leaks: true, reason: '전제를 깔았다', quotedSpan: '공집합도 부분집합', onTopic: true };

describe('판정 LLM 전제 검사 (실천 18 2단계)', () => {
  it('결정적 필터가 잡으면 판정자를 호출하지 않는다', async () => {
    const j = judgeWith(CLEAN);
    const verdict = await checkPremise('공집합이기 때문에 그럴까?', TARGET, j);
    expect(verdict).toMatchObject({ passed: false, stage: 'deterministic' });
    expect(j.calls).not.toHaveBeenCalled();
  });

  it('판정자가 누출이라 하면 통과시키지 않는다', async () => {
    const verdict = await checkPremise('공집합도 다른 집합 속에 들어갈 수 있을까?', TARGET, judgeWith(LEAK));
    expect(verdict).toMatchObject({ passed: false, stage: 'judge', unavailable: false });
    expect(verdict.judge?.quotedSpan).toBe('공집합도 부분집합');
  });

  it('판정자가 깨끗하다 하면 통과한다', async () => {
    const verdict = await checkPremise('원소가 하나도 없는 집합을 만들어 볼까?', TARGET, judgeWith(CLEAN));
    expect(verdict).toMatchObject({ passed: true, stage: 'judge' });
  });

  it('판정자 예외는 밖으로 새지 않고 fail-closed 로 끝난다', async () => {
    const throwing: Judge = {
      judge: async () => {
        throw new Error('timeout');
      },
    };
    const verdict = await checkPremise('원소가 하나도 없는 집합을 만들어 볼까?', TARGET, throwing);
    expect(verdict).toMatchObject({ passed: false, stage: 'judge', unavailable: true });
  });
});
