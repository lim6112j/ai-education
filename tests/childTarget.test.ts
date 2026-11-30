import { describe, expect, it } from 'vitest';
import { detectChallenge, detectReachedTarget } from '../src/validation/childTarget.js';

const TARGET = '공집합은 모든 집합의 부분집합이다';

describe('아이의 목표 도달 탐지 (스펙 §9.6.1)', () => {
  it('아이가 target_answer에 도달하면 true', () => {
    expect(detectReachedTarget('공집합은 모든 집합의 부분집합이야!', TARGET)).toBe(true);
  });

  it('부분만 겹치면 false (오탐 방지)', () => {
    expect(detectReachedTarget('공집합은 아무것도 없어', TARGET)).toBe(false);
  });

  it('개념명이 겹치는 것만으로는 도달이 아니다 (개념명은 비교에서 제외)', () => {
    const subset = 'A의 모든 원소가 B의 원소이면 A는 B의 부분집합이다';
    expect(detectReachedTarget('A가 B의 부분집합이면 B도 A의 부분집합이야?', subset, ['부분집합'])).toBe(false);
    expect(detectReachedTarget('A의 모든 원소가 B에 있으면 A는 B의 부분집합이지!', subset, ['부분집합'])).toBe(true);
  });

  it('짧은 발화는 false', () => {
    expect(detectReachedTarget('공집합', TARGET)).toBe(false);
  });
});

describe('아이의 이의 제기 탐지 (스펙 §5.6)', () => {
  it('AI 발화에 대한 이의 제기를 잡는다', () => {
    expect(detectChallenge('선생님 그거 틀린 것 같은데요')).toBe(true);
    expect(detectChallenge('정말이야?')).toBe(true);
    expect(detectChallenge('확실해?')).toBe(true);
  });

  it('보통 질문은 이의 제기가 아니다', () => {
    expect(detectChallenge('그럼 공집합은 뭐야?')).toBe(false);
  });
});
