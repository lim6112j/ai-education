import { describe, expect, it } from 'vitest';
import { checkScope } from '../src/validation/scopeCheck.js';
import type { JudgeVerdict } from '../src/validation/premiseGuard.js';

const ON_TOPIC: JudgeVerdict = { leaks: false, reason: '', quotedSpan: '', onTopic: true };
const OFF_TOPIC: JudgeVerdict = { leaks: false, reason: '주제를 벗어남', quotedSpan: '', onTopic: false };

describe('범위 검사 (스펙 §5.5)', () => {
  it('질문 하나짜리는 통과한다', () => {
    expect(checkScope('질문 하나?', null)).toEqual({ passed: true, reasons: [] });
  });

  it('물음표가 둘이면 실패한다', () => {
    expect(checkScope('질문 하나? 또 다른 질문?', null).reasons).toContain('not-a-single-question');
  });

  it('물음표가 없으면 실패한다', () => {
    expect(checkScope('그냥 문장입니다.', null).reasons).toContain('not-a-single-question');
  });

  it('전각 물음표도 하나로 센다', () => {
    expect(checkScope('공집합일까？', null).passed).toBe(true);
  });

  it('판정자가 주제를 벗어났다 하면 실패한다', () => {
    expect(checkScope('질문?', OFF_TOPIC).reasons).toContain('off-topic');
  });

  it('판정자가 주제 안이라 하면 통과한다', () => {
    expect(checkScope('질문?', ON_TOPIC).passed).toBe(true);
  });
});
