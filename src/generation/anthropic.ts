/**
 * Anthropic Claude 어댑터. ANTHROPIC_API_KEY 가 있을 때 사용.
 * fetch 기반으로 동작하며 외부 의존성 없이 구현.
 */

import { buildSystemPrompt, buildTurnPrompt, OUTPUT_FORMAT_INSTRUCTION } from './prompt.js';
import type { GenerationContext, GeneratedQuestion, LlmClient } from './llm.js';
import { MockLlmClient } from './mockLlm.js';

export interface AnthropicClientOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

export class AnthropicLlmClient implements LlmClient {
  readonly name = 'anthropic';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: AnthropicClientOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? 'claude-sonnet-4-5-20250929';
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedQuestion> {
    const system = `${buildSystemPrompt(ctx.subgraph.gradeBand)}\n\n${OUTPUT_FORMAT_INSTRUCTION}`;
    const user = buildTurnPrompt(ctx);

    const res = await this.fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 1024,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Anthropic API error ${res.status}: ${body.slice(0, 200)}`);
    }

    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = data.content?.find((c) => c.type === 'text')?.text ?? '';

    return parseGeneratedQuestion(text);
  }
}

/** 모델 출력에서 JSON 블록을 추출해 계약 타입으로 파싱 */
export function parseGeneratedQuestion(raw: string): GeneratedQuestion {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('no JSON object found in model output');

  const parsed = JSON.parse(match[0]) as GeneratedQuestion;

  if (typeof parsed.nextQuestion !== 'string' || parsed.nextQuestion.length === 0) {
    throw new Error('nextQuestion missing');
  }
  if (!Array.isArray(parsed.citedNodeIds)) {
    throw new Error('citedNodeIds missing');
  }
  const move = parsed.scaffoldMove;
  if (move !== '모범 제시' && move !== '변형 유도' && move !== '메타인지 코칭') {
    throw new Error(`invalid scaffoldMove: ${String(move)}`);
  }
  return parsed;
}

/** 환경에 따라 클라이언트 선택: 키가 있으면 Anthropic, 없으면 결정적 Mock */
export function createLlmClient(env: Record<string, string | undefined> = process.env): LlmClient {
  const apiKey = env['ANTHROPIC_API_KEY'];
  if (apiKey && apiKey.length > 0) {
    return new AnthropicLlmClient({ apiKey });
  }
  return new MockLlmClient();
}
