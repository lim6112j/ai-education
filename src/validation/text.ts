/**
 * 텍스트 정규화와 최장 공통 부분 문자열.
 *
 * 옛 leakGuard 의 LCS 유틸을 그대로 옮겼다. 용도가 바뀌었다: "AI 가 답을 흘렸나"가
 * 아니라 "아이가 목표 문장에 도달했나"(childTarget)와 "판정 stub 이 누출을 잡나"에 쓴다.
 */

const NOISE = /[\s.,!?;:'"()[\]{}·~…“”‘’<>\-_，？！、；：（）「」【】]/g;

export function normalizeText(text: string): string {
  return text.toLowerCase().replace(NOISE, '').trim();
}

/** 최장 공통 부분 문자열 (DP). 빈 문자열이면 ''. */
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
