import { describe, expect, it } from 'vitest';
import { extractQuestion, parseJudgeVerdict } from '../src/generation/parse.js';

describe('판정 출력 파서', () => {
  it('코드블록으로 감싼 JSON을 파싱한다', () => {
    const raw = '```json\n{"leaks": true, "reason": "전제", "quoted_span": "공집합도", "on_topic": false}\n```';
    expect(parseJudgeVerdict(raw)).toEqual({ leaks: true, reason: '전제', quotedSpan: '공집합도', onTopic: false });
  });

  it('작은따옴표 JSON도 파싱한다', () => {
    const raw = "{'leaks': false, 'reason': '', 'quoted_span': '', 'on_topic': true}";
    expect(parseJudgeVerdict(raw)).toMatchObject({ leaks: false, onTopic: true });
  });

  it('깨진 출력은 예외를 던진다 (fail-closed 근거)', () => {
    expect(() => parseJudgeVerdict('그 질문은 괜찮아 보입니다')).toThrow();
  });
});

describe('질문 문장 추출', () => {
  it('JSON으로 감싼 next_question 값을 꺼낸다', () => {
    expect(extractQuestion('{"next_question": "공집합은 뭐야?"}')).toBe('공집합은 뭐야?');
  });

  it('여러 줄이면 물음표가 있는 줄을 고른다', () => {
    expect(extractQuestion('좋은 질문이야!\n공집합도 부분집합일까?')).toBe('공집합도 부분집합일까?');
  });
});
