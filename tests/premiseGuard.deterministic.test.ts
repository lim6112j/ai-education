import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { deterministicCheck } from '../src/validation/premiseGuard.js';

interface GuardCase {
  id: string;
  kind: string;
  expect?: 'leak' | 'safe';
  text?: string;
}

const CASES = (parse(readFileSync('tests/fixtures/eval-cases.yaml', 'utf8')) as GuardCase[]).filter(
  (c) => c.kind === 'guard',
);

describe('결정적 서술·전제 필터 (실천 18 1단계)', () => {
  it('인과 접속이 있는 질문을 잡는다', () => {
    expect(deterministicCheck('공집합은 모든 집합의 부분집합이기 때문에, 왜 그런지 볼까?')).toMatchObject({
      passed: false,
      rule: 'causal-connector',
    });
  });

  it('서술문을 잡는다', () => {
    expect(deterministicCheck('A는 B의 부분집합이다')).toMatchObject({
      passed: false,
      rule: 'declarative-ending',
    });
  });

  it('질문 뒤에 붙은 서술문도 잡는다 (문장 단위 검사)', () => {
    expect(deterministicCheck('A에서 B에 없는 원소만 모은 게 차집합이야. 그럼 확인해 볼까?')).toMatchObject({
      passed: false,
    });
  });

  it('정의 동사를 잡는다', () => {
    expect(deterministicCheck('집합이란 잘 정해진 모임을 뜻한다')).toMatchObject({
      passed: false,
      rule: 'definition-pattern',
    });
  });

  it('전제 표지(유도 질문)를 잡는다', () => {
    expect(deterministicCheck('부분집합이면서 서로 다르면 진부분집합인데, 왜 그럴까?')).toMatchObject({
      passed: false,
      rule: 'presupposition-marker',
    });
  });

  it('물음표가 둘 이상이면 잡는다', () => {
    expect(deterministicCheck('공집합일까? 아닐까?')).toMatchObject({
      passed: false,
      rule: 'multiple-questions',
    });
  });

  it('전각 물음표 하나는 정상 질문이다', () => {
    expect(deterministicCheck('공집합도 부분집합일까？')).toEqual({ passed: true, rule: null, matched: null });
  });

  it('정상 질문은 통과한다', () => {
    expect(deterministicCheck('원소가 하나도 없는 집합을 만들어 볼까?').passed).toBe(true);
  });

  it('픽스처의 명백한 누출 중 3건 이상을 LLM 없이 잡는다', () => {
    const caught = CASES.filter((c) => c.expect === 'leak' && c.text && !deterministicCheck(c.text).passed);
    expect(caught.length).toBeGreaterThanOrEqual(3);
  });
});
