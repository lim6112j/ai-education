import { describe, expect, it } from 'vitest';
import { longestCommonSubstring, normalizeText } from '../src/validation/text.js';

describe('텍스트 유틸', () => {
  it('공백·문장부호·전각 물음표를 제거하고 소문자화한다', () => {
    expect(normalizeText('A = {1, 2}， 공집합？')).toBe('a=12공집합');
  });

  it('최장 공통 부분 문자열을 돌려준다', () => {
    expect(longestCommonSubstring('공집합은모든집합의부분집합이다', '공집합은아무것도없어')).toBe('공집합은');
    expect(longestCommonSubstring('', 'abc')).toBe('');
  });
});
