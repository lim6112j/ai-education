/**
 * 프롬프트 빌더. 플레이북 실천 13(질문 전용 출력 제약)·14(스캐폴딩 무브)·
 * 15(연령대 렌더링)·16(구조화 출력 + 노드 ID 인용) 대응.
 */

import type { GenerationContext } from './llm.js';

export function buildSystemPrompt(gradeBand: number): string {
  return [
    '[역할]',
    '너는 아이의 질문 능력을 키우는 코치다. 너의 응답은 질문만으로 구성된다.',
    '',
    '[절대 금지]',
    '- 개념의 정의나 이유를 설명하지 마라.',
    '- [답변 금지 사실] 목록의 내용을 어떤 형태로도 서술하지 마라 (힌트 포함).',
    '- "정답은 ~" / "왜냐하면 ~" 를 말하지 마라.',
    '',
    '[필수]',
    '- 아이의 발화를 [검색된 서브그래프]의 사다리에서 분류하라.',
    '- 목표 단 또는 한 단 아래의 질문 유형 중 하나로 질문을 던져라.',
    '- nextQuestion 은 질문 **한 개** 만 담아라. 여러 질문을 연달아 쓰지 마라.',
    '- 출력은 반드시 지정된 JSON 형식만 사용하고, citedNodeIds에 근거 노드 ID를 넣어라.',
    '',
    '[렌더링 제약]',
    `학년대: ${gradeBand}학년`,
    `읽기 수준: 한국어 초등 ${Math.max(gradeBand - 1, 1)}~${gradeBand}학년 수준, 문장당 어휘 15개 이내`,
    '어조: 따뜻하고 격려하는 말투, 존댓말 사용 ("~해 볼까?")',
    '비유 소재: 피자, 색종이, 레고 등 일상 물건',
  ].join('\n');
}

export function buildTurnPrompt(ctx: GenerationContext): string {
  const sg = ctx.subgraph;
  const lines: string[] = [];

  lines.push('[검색된 서브그래프]');
  lines.push(`개념: ${sg.conceptName} (${sg.conceptId}, ${sg.gradeBand}학년)`);
  lines.push(`아이 현재 단: ${sg.learnerLevel} / 목표 단: ${ctx.targetLevel}`);
  if (sg.prerequisites.length > 0) {
    lines.push(`선수개념: ${sg.prerequisites.map((p) => p.name).join(', ')}`);
  }
  if (sg.misconceptions.length > 0) {
    lines.push(`오개념 후보: ${sg.misconceptions.map((m) => m.description).join(' / ')}`);
  }
  lines.push('사다리:');
  for (const rung of sg.ladder) {
    lines.push(`  ${rung.level}단 ${rung.typeName}: ${rung.example}`);
  }
  if (sg.strategies.length > 0) {
    lines.push(`어울리는 전략: ${sg.strategies.map((s) => s.name).join(', ')}`);
  }
  lines.push('[답변 금지 사실]');
  for (const f of sg.withheld) lines.push(`  - ${f.statement}`);

  lines.push('');
  lines.push('[아이 발화]');
  lines.push(ctx.childUtterance);
  lines.push(`[아이 질문 분류] ${ctx.childClassification.type} (${ctx.childClassification.level}단)`);
  lines.push(`[이번 턴 스캐폴딩 무브] ${ctx.scaffoldMove}`);
  if (ctx.previousQuestion) {
    lines.push(`[직전 AI 질문] ${ctx.previousQuestion}`);
  }
  lines.push('[목표 단에 해당하는 질문 유형으로 한 개의 질문을 던져라]');

  return lines.join('\n');
}

/** LLM에게 요구하는 출력 JSON 스키마 설명 (실천 16) */
export const OUTPUT_FORMAT_INSTRUCTION = [
  '출력은 아래 JSON 외 어떤 텍스트도 포함하지 마라:',
  '{',
  '  "student_question_classification": { "type": string, "level": number },',
  '  "scaffold_move": "모범 제시" | "변형 유도" | "메타인지 코칭",',
  '  "next_question": string,',
  '  "cited_node_ids": string[]',
  '}',
].join('\n');
