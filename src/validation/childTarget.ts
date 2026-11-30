/**
 * 아이 발화에서 목표 도달과 이의 제기를 탐지한다. 스펙 §5.6 / §9.6.1.
 *
 * 이 시스템의 진짜 성과 지표는 "답을 맞혔는가"가 아니라 "아이가 목표 문장에
 * 도달했는가"와 "AI의 주장에 이의를 제기했는가"다. 둘 다 결정적으로 탐지한다 —
 * 판정 LLM 에 맡기면 가장 중요한 순간에 가장 불안정한 판정을 쓰게 된다.
 */

import { longestCommonSubstring, normalizeText } from './text.js';

/** 목표 문장 도달로 보는 최소 공통 길이 */
export const REACHED_MIN_CHARS = 6;

/** 개념명·별칭을 제거한다 — 공유 어휘가 "도달"로 오판되는 것을 막는다(옛 leakGuard 와 같은 이유). */
function stripTerms(text: string, ignoreTerms: readonly string[]): string {
  let out = normalizeText(text);
  for (const term of ignoreTerms) {
    const t = normalizeText(term);
    if (t.length === 0) continue;
    out = out.split(t).join('');
  }
  return out;
}

/** 정규화 후 개념명을 뺀 최장 공통 부분 문자열이 충분히 길면 도달로 본다. */
export function detectReachedTarget(
  utterance: string,
  targetAnswer: string,
  ignoreTerms: readonly string[] = [],
): boolean {
  const said = stripTerms(utterance, ignoreTerms);
  const target = stripTerms(targetAnswer, ignoreTerms);
  if (said.length < REACHED_MIN_CHARS || target.length < REACHED_MIN_CHARS) return false;
  return longestCommonSubstring(said, target).length >= REACHED_MIN_CHARS;
}

const CHALLENGE = /틀린\s*것\s*같|아닌\s*것\s*같|정말이야|정말\s*[?？]|확실해|확실한\s*거야/;

export function detectChallenge(utterance: string): boolean {
  return CHALLENGE.test(utterance);
}
