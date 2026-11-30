/**
 * Anthropic Claude 어댑터. ANTHROPIC_API_KEY 가 있을 때 사용.
 *
 * Claude 는 구조화 출력을 신뢰할 수 있으나, 메타데이터는 항상 그래프에서
 * 결정적으로 채우는 정책(completeGeneratedQuestion)을 통일해서 적용한다.
 */

import { buildSystemPrompt, buildTurnPrompt, OUTPUT_FORMAT_INSTRUCTION } from './prompt.js';
import type { GenerationContext, GeneratedQuestion, LlmClient } from './llm.js';
import { completeGeneratedQuestion } from './llm.js';
import { proxyAwareFetch } from './proxyFetch.js';
import { extractQuestion } from './openrouter.js';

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
    this.fetchImpl = opts.fetchImpl ?? proxyAwareFetch;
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
    const nextQuestion = extractQuestion(text);

    if (nextQuestion.length === 0) {
      throw new Error('Anthropic returned empty question');
    }

    return completeGeneratedQuestion({ nextQuestion }, ctx);
  }
}
