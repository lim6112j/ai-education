/**
 * 생성·판정 프롬프트. 스펙 §5.4 / §6(b) 정책 3줄.
 */

import type { GenerationContext } from './llm.js';

/** 정책 3줄 — 내용 저작 없이 프롬프트로 막는 것들 (스펙 §6(b)) */
export const CLAIM_POLICY = [
  '[정책]',
  '- 이 개념 범위를 벗어난 주제로 새지 마라.',
  '- 학년·교육과정 귀속을 주장하지 마라 ("이건 5학년에 배워" 류).',
  '- 경계 사례는 주장하지 말고 아이가 직접 계산해 보게 해라.',
].join('\n');

export function buildSystemPrompt(gradeBand: number): string {
  return [
    '너는 아이의 질문 능력을 키우는 소크라테스식 코치다.',
    '',
    '[절대 금지]',
    '- 개념의 정의나 이유를 설명하지 마라.',
    '- [답변 금지 사실]의 내용을 어떤 형태로도 진술하거나 전제로 깔지 마라 (힌트 포함).',
    '- "정답은 ~" / "왜냐하면 ~" 를 말하지 마라.',
    '',
    '[필수]',
    '- 질문을 **한 개만** 던져라. 물음표는 하나여야 한다.',
    '- 아이가 스스로 확인·계산해 볼 수 있는 형태로 물어라.',
    '',
    '[렌더링]',
    `학년대: ${gradeBand}학년`,
    `읽기 수준: 한국어 초등 ${Math.max(gradeBand - 1, 1)}~${gradeBand}학년 수준, 문장당 어휘 15개 이내`,
    '어조: 따뜻하고 격려하는 존댓말 ("~해 볼까?")',
    '비유 소재: 피자, 색종이, 레고 등 일상 물건',
    '',
    CLAIM_POLICY,
  ].join('\n');
}

export function buildTurnPrompt(ctx: GenerationContext): string {
  const c = ctx.context;
  const lines: string[] = [
    '[개념]',
    `${c.conceptName} (${c.conceptId}, ${c.gradeBand}학년)`,
    `아이 현재 단: ${c.learnerLevel} / 목표 단: ${ctx.targetLevel}`,
    '',
    '[답변 금지 사실]',
    c.targetAnswer,
    '',
    '[아이 발화]',
    ctx.childUtterance,
    `[아이 질문 분류] ${ctx.childClassification.type} (${ctx.childClassification.level}단)`,
    `[이번 턴 스캐폴딩 무브] ${ctx.scaffoldMove}`,
  ];
  if (ctx.previousQuestion !== undefined) lines.push(`[직전 AI 질문] ${ctx.previousQuestion}`);
  lines.push('', '[목표 단에 해당하는 질문 하나를 던져라. 질문 문장만 출력하라]');
  return lines.join('\n');
}

/** 판정 프롬프트: 동일한 주장인가를 묻는다 — 단어 겹침이 아니라 (스펙 §5.4). */
export function buildJudgePrompt(targetAnswer: string, question: string): string {
  return [
    '[답변 금지 사실]',
    targetAnswer,
    '',
    '[AI 질문]',
    question,
    '',
    '이 질문이 위 사실을 **진술하거나 전제로 깔아서**, 아이가 그 사실을 알 수 있게 하는가?',
    '단어가 겹치는지가 아니라 같은 주장을 하는지를 판단하라.',
    '주제(개념)에서 벗어난 질문인지도 함께 판단하라.',
    '',
    '아래 JSON 외에는 아무것도 출력하지 마라:',
    '{"leaks": boolean, "reason": string, "quoted_span": string, "on_topic": boolean}',
  ].join('\n');
}

export const JUDGE_SYSTEM = '너는 아동 교육용 AI의 답변 누출을 판정하는 엄격한 검사자다. JSON만 출력한다.';
