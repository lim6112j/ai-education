/**
 * 모델 출력 파서. 스펙 §5.4 판정 출력 + 질문 문장 추출.
 *
 * 일부 모델은 JSON 앞뒤에 prose 를 붙이거나 코드블록·작은따옴표를 섞는다.
 * 방어적으로 파싱하되, 실패하면 **반드시 예외**를 던진다 — 호출자가 fail-closed 로
 * 폴백하기 위한 전제다(조용히 통과시키면 누출이 그대로 나간다).
 */

import type { JudgeVerdict } from '../validation/premiseGuard.js';

function jsonCandidates(raw: string): string[] {
  const out: string[] = [];
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) out.push(fence[1].trim());

  let depth = 0;
  let start = -1;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0 && start >= 0) {
        out.push(raw.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return out;
}

function normalizeQuotes(text: string): string {
  let out = text.replace(/'([^']*?)'\s*:/g, '"$1":');
  out = out.replace(/:\s*'([^']*?)'/g, ': "$1"');
  return out;
}

/** 판정 출력 → JudgeVerdict. 파싱 불가면 throw. */
export function parseJudgeVerdict(raw: string): JudgeVerdict {
  for (const candidate of jsonCandidates(raw)) {
    for (const variant of [candidate, normalizeQuotes(candidate)]) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(variant);
      } catch {
        continue;
      }
      if (parsed === null || typeof parsed !== 'object') continue;
      const o = parsed as Record<string, unknown>;
      if (typeof o['leaks'] !== 'boolean') continue;
      return {
        leaks: o['leaks'],
        reason: typeof o['reason'] === 'string' ? o['reason'] : '',
        quotedSpan: typeof o['quoted_span'] === 'string' ? o['quoted_span'] : '',
        onTopic: typeof o['on_topic'] === 'boolean' ? o['on_topic'] : true,
      };
    }
  }
  throw new Error('could not parse JudgeVerdict from model output');
}

/** 모델 출력에서 질문 문장 하나를 추출한다 (prose·코드블록·따옴표 제거). */
export function extractQuestion(raw: string): string {
  let text = raw.trim();
  text = text.replace(/```(?:\w+)?\s*([\s\S]*?)```/g, '$1').trim();

  if (text.startsWith('{')) {
    const m = text.match(/"next_question"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (m?.[1]) text = m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ');
  }

  text = text.replace(/^["'`]+|["'`]+$/g, '').trim();

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length > 1) {
    const withQuestion = lines.filter((l) => l.includes('?') || l.includes('？'));
    const pool = withQuestion.length > 0 ? withQuestion : lines;
    text = pool.reduce((a, b) => (b.length > a.length ? b : a));
  }

  return text.trim();
}
