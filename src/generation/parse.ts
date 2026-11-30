/**
 * LLM 출력 파서 (Anthropic / OpenRouter 공용).
 * 플레이북 실천 16의 구조화 출력 계약으로 변환한다.
 *
 * GLM 등 일부 모델은 JSON 앞뒤에 prose 를 붙이거나, ```json 코드블록으로 감싸거나,
 * 작은따옴표를 섞어 쓴다. 이를 모두 허용하도록 방어적으로 파싱한다.
 */

import type { GeneratedQuestion } from './llm.js';

const SCAFFOLD_MOVES = ['모범 제시', '변형 유도', '메타인지 코칭'] as const;

function extractJsonCandidates(raw: string): string[] {
  const candidates: string[] = [];

  // 1) ```json ... ``` 코드블록
  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.push(fence[1].trim());

  // 2) 균형 잡힌 중괄호 블록 (가장 바깥 것부터)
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
        candidates.push(raw.slice(start, i + 1));
        start = -1;
      }
    }
  }

  return candidates;
}

/** 작은따옴표 JSON 을 큰따옴표 JSON 으로 정규화 (GLM 등 일부 모델 대응) */
function normalizeQuotes(text: string): string {
  // 키: 'key': → "key":
  let out = text.replace(/'([^']*?)'\s*:/g, '"$1":');
  // 값: : 'value' → : "value"
  out = out.replace(/:\s*'([^']*?)'/g, ': "$1"');
  return out;
}

export function parseGeneratedQuestion(raw: string): GeneratedQuestion {
  let lastError: Error | undefined;

  for (const candidate of extractJsonCandidates(raw)) {
    // 원문과 작은따옴표 정규화 버전을 모두 시도
    for (const variant of [candidate, normalizeQuotes(candidate)]) {
      try {
        const parsed = JSON.parse(variant) as GeneratedQuestion;
        const normalized = normalize(parsed);
        if (normalized) return normalized;
      } catch (e) {
        lastError = e as Error;
      }
    }
  }

  throw new Error(
    `could not parse GeneratedQuestion from model output: ${lastError?.message ?? 'no JSON found'}`,
  );
}

/** 계약 검증 + 정규화. 실패 시 undefined */
function normalize(parsed: GeneratedQuestion): GeneratedQuestion | undefined {
  const nextQuestion = parsed?.nextQuestion;
  if (typeof nextQuestion !== 'string' || nextQuestion.trim().length === 0) return undefined;

  const cited = Array.isArray(parsed.citedNodeIds)
    ? parsed.citedNodeIds.filter((id): id is string => typeof id === 'string')
    : [];
  if (cited.length === 0) return undefined;

  const rawMove = parsed.scaffoldMove;
  const move = (SCAFFOLD_MOVES as readonly string[]).includes(rawMove)
    ? (rawMove as GeneratedQuestion['scaffoldMove'])
    : '모범 제시';

  const cls = parsed.studentQuestionClassification;
  const type = typeof cls?.type === 'string' ? cls.type : '이해';
  const level = typeof cls?.level === 'number' && cls.level >= 1 && cls.level <= 5 ? cls.level : 2;

  return {
    studentQuestionClassification: { type, level },
    scaffoldMove: move,
    nextQuestion: nextQuestion.trim(),
    citedNodeIds: cited,
  };
}
