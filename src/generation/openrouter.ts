/**
 * OpenRouter 어댑터. OPENROUTER_API_KEY 가 있을 때 사용.
 * OpenAI 호환 chat/completions API.
 *
 * 주의: glm-5.3-flash 등 reasoning 모델은 JSON 구조화 출력 계약을 신뢰할 수 없다
 * (키 1개만 채우고 내부 추론을 값에 쏟아냄). 따라서 이 클라이언트는 모델에게
 * **질문 문장만** 생성하게 하고, 메타데이터(분류·사다리 단·인용 노드)는
 * completeGeneratedQuestion() 이 그래프에서 결정적으로 채운다.
 */

import { buildSystemPrompt, buildTurnPrompt } from './prompt.js';
import type {
  GeneratedQuestion,
  GeneratedQuestionText,
  GenerationContext,
  LlmClient,
} from './llm.js';
import { completeGeneratedQuestion } from './llm.js';
import { proxyAwareFetch } from './proxyFetch.js';

export const OPENROUTER_DEFAULT_MODEL = 'glm-5.3-flash';

export interface OpenRouterClientOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

/** 질문 문장만 뽑아내는 시스템 프롬프트 */
function buildQuestionOnlySystemPrompt(gradeBand: number): string {
  return [
    '너는 아이의 질문 능력을 키우는 소크라테스식 코치다.',
    '',
    '[절대 금지]',
    '- 개념의 정의나 이유를 설명하지 마라.',
    '- "정답은 ~" / "왜냐하면 ~" 를 말하지 마라.',
    '- [답변 금지 사실] 목록의 내용을 어떤 형태로도 서술하지 마라.',
    '',
    '[필수]',
    '- 아이의 발화를 보고, [검색된 서브그래프] 사다리의 목표 단에 맞는 질문을 **한 개** 던져라.',
    '- 출력은 질문 문장 **한 줄만**. 인사·설명·JSON·따옴표 없이 질문 자체만 써라.',
    `- 학년대: ${gradeBand}학년. 읽기 수준 초등 ${Math.max(gradeBand - 1, 1)}~${gradeBand}학년.`,
    '- 어조는 따뜻하고 격려하는 존댓말 ("~해 볼까?").',
  ].join('\n');
}

/** 모델 출력에서 질문 문장을 추출 (prose/코드블록/따옴표 제거) */
export function extractQuestion(raw: string): string {
  let text = raw.trim();

  // 코드블록 제거
  text = text.replace(/```(?:\w+)?\s*([\s\S]*?)```/g, '$1').trim();

  // JSON 으로 감싼 경우 nextQuestion 값만 추출
  if (text.startsWith('{')) {
    const m = text.match(/"next_question"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (m?.[1]) text = m[1].replace(/\\"/g, '"').replace(/\\n/g, ' ');
  }

  // 앞뒤 따옴표 제거
  text = text.replace(/^["'`]+|["'`]+$/g, '').trim();

  // 여러 줄이면 마지막 비어있지 않은 줄(질문)을 취하되, 가장 긴 문장을 선택
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length > 1) {
    // 질문표가 있는 줄 우선, 그중 가장 긴 줄
    const withQ = lines.filter((l) => l.includes('?') || l.includes('?'));
    const pool = withQ.length > 0 ? withQ : lines;
    text = pool.reduce((a, b) => (b.length > a.length ? b : a));
  }

  return text.trim();
}

export class OpenRouterLlmClient implements LlmClient {
  readonly name = 'openrouter';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OpenRouterClientOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? OPENROUTER_DEFAULT_MODEL;
    this.fetchImpl = opts.fetchImpl ?? proxyAwareFetch;
  }

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedQuestion> {
    const system = buildQuestionOnlySystemPrompt(ctx.subgraph.gradeBand);
    const user = buildTurnPrompt(ctx);

    const res = await this.fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 512,
        temperature: 0.7,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`OpenRouter API error ${res.status}: ${body.slice(0, 300)}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (data.error?.message) {
      throw new Error(`OpenRouter API error: ${data.error.message.slice(0, 200)}`);
    }

    const raw = data.choices?.[0]?.message?.content ?? '';
    const nextQuestion = extractQuestion(raw);
    if (nextQuestion.length === 0) {
      throw new Error('OpenRouter returned empty question');
    }

    // 메타데이터는 그래프에서 결정적으로 채운다
    return completeGeneratedQuestion({ nextQuestion }, ctx);
  }
}

/**
 * 환경에 따라 클라이언트 선택.
 * 우선순위: OpenRouter > Anthropic > Mock
 * 모델은 OPENROUTER_MODEL / ANTHROPIC_MODEL 로 오버라이드 가능.
 */
export function createLlmClient(env: Record<string, string | undefined> = process.env): LlmClient {
  const openRouterKey = env['OPENROUTER_API_KEY'];
  if (openRouterKey && openRouterKey.length > 0) {
    return new OpenRouterLlmClient({
      apiKey: openRouterKey,
      model: env['OPENROUTER_MODEL'] ?? OPENROUTER_DEFAULT_MODEL,
    });
  }

  const anthropicKey = env['ANTHROPIC_API_KEY'];
  if (anthropicKey && anthropicKey.length > 0) {
    return new AnthropicLlmClient({
      apiKey: anthropicKey,
      model: env['ANTHROPIC_MODEL'],
    });
  }

  return new MockLlmClient();
}

import { AnthropicLlmClient } from './anthropic.js';
import { MockLlmClient } from './mockLlm.js';
