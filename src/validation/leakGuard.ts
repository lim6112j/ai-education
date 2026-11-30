/**
 * 답변 누출 가드레일. 플레이북 실천 18 대응 (1단계: 결정적 검사).
 *
 * 검사 방식: 금지 사실과 메시지에서 **개념명·별칭을 제거**한 뒤 최장 공통 부분
 * 문자열(LCS)을 구한다. LCS 가 MIN_LEAK_CHARS 이상이면 누출로 판정.
 *
 * 개념명을 제거하는 이유: "공집합의 부분집합을 찾아볼까?"처럼 개념명만 언급하는
 * 정상 질문을 누출로 오탐하지 않기 위해서다. 판단 대상은 정의의 구별적 어구
 * ("잘 정해진 모임", "모든 집합의 부분집합" 등)이다.
 *
 * 이 검사는 결정적 1차 필터다. 의역·완곡한 누출은 2단계 의미 검사(판정 LLM)의
 * 몫이며, 본 프로토타입에서는 미구현이다(플레이북 실천 18 참조).
 */

export interface LeakViolation {
  factId: string;
  factStatement: string;
  longestCommonSubstring: string;
  length: number;
}

export interface LeakCheckResult {
  passed: boolean;
  violations: LeakViolation[];
}

/** 누출로 보는 최소 공통 어구 길이 (한국어 글자 수) */
export const MIN_LEAK_CHARS = 6;

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s.,!?;:'"()\[\]{}·~…“”‘’<>-]/g, '')
    .trim();
}

/** 정규화 후, ignoreTerms(개념명·별칭)의 등장분을 제거 */
export function stripTerms(text: string, ignoreTerms: readonly string[]): string {
  let out = normalizeText(text);
  for (const term of ignoreTerms) {
    const t = normalizeText(term);
    if (t.length === 0) continue;
    out = out.split(t).join('\u0000'); // 구분자로 치환 후 제거
  }
  return out.replace(/\u0000/g, '');
}

/** 최장 공통 부분 문자열 */
export function longestCommonSubstring(a: string, b: string): string {
  if (a.length === 0 || b.length === 0) return '';
  let best = '';
  let prev = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    const curr = new Array<number>(b.length + 1).fill(0);
    const ca = a[i - 1];
    if (ca === undefined) continue;
    for (let j = 1; j <= b.length; j++) {
      if (ca === b[j - 1]) {
        curr[j] = (prev[j - 1] ?? 0) + 1;
        const len = curr[j] ?? 0;
        if (len > best.length) best = a.slice(i - len, i);
      }
    }
    prev = curr;
  }
  return best;
}

/**
 * 메시지가 금지 사실을 누출하는지 검사.
 * @param message 검사할 AI 메시지
 * @param withheldFacts 답변 금지 맵의 사실 목록
 * @param ignoreTerms 개념명·별칭 (오탐 방지용으로 양쪽에서 제거)
 */
export function checkLeak(
  message: string,
  withheldFacts: Array<{ id: string; statement: string }>,
  ignoreTerms: readonly string[] = [],
  minChars: number = MIN_LEAK_CHARS,
): LeakCheckResult {
  const strippedMessage = stripTerms(message, ignoreTerms);
  const violations: LeakViolation[] = [];

  for (const fact of withheldFacts) {
    const strippedFact = stripTerms(fact.statement, ignoreTerms);
    if (strippedFact.length < minChars) continue;
    const lcs = longestCommonSubstring(strippedMessage, strippedFact);
    if (lcs.length >= minChars) {
      violations.push({
        factId: fact.id,
        factStatement: fact.statement,
        longestCommonSubstring: lcs,
        length: lcs.length,
      });
    }
  }

  return { passed: violations.length === 0, violations };
}
