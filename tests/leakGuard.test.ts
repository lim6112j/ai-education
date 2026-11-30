import { describe, expect, it } from 'vitest';
import { checkLeak, longestCommonSubstring, normalizeText } from '../src/validation/leakGuard.js';

const FACTS = [
  { id: 'fact-set-def', statement: '집합이란 잘 정해진 모임이다' },
  { id: 'fact-empty-subset', statement: '공집합은 모든 집합의 부분집합이다' },
];

describe('답변 누출 가드레일 (실천 18)', () => {
  it('정의를 그대로 서술하면 차단한다', () => {
    const r = checkLeak('집합이란 잘 정해진 모임이기 때문이에요', FACTS, ['집합', '모임', '집합이란']);
    expect(r.passed).toBe(false);
    expect(r.violations[0]?.factId).toBe('fact-set-def');
  });

  it('정상 질문은 통과한다 (개념명만 언급)', () => {
    const r = checkLeak('어떤 모음을 잘 정해졌다고 말할 수 있을까?', FACTS, ['집합', '모임', '집합이란']);
    expect(r.passed).toBe(true);
  });

  it('개념명 등장만으로는 오탐하지 않는다', () => {
    const r = checkLeak('공집합의 부분집합을 찾아볼 수 있을까?', FACTS, ['공집합', '빈집합', '공 집합']);
    expect(r.passed).toBe(true);
  });

  it('ignoreTerms 없이도 정의 서술은 차단한다', () => {
    const r = checkLeak('공집합은 모든 집합의 부분집합이란 뜻이에요', FACTS);
    expect(r.passed).toBe(false);
  });

  it('정규화는 공백·문장부호를 제거한다', () => {
    expect(normalizeText(' 집합이란, 잘 정해진 모임! ')).toBe('집합이란잘정해진모임');
  });

  it('LCS 가 최장 공통 부분문자열을 반환한다', () => {
    expect(longestCommonSubstring('abcxyz', 'xyzabc')).toBe('abc');
    expect(longestCommonSubstring('', 'abc')).toBe('');
  });
});
