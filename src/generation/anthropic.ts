/**
 * Anthropic 어댑터 (messages API). 계약은 OpenRouter 와 동일하다.
 */

import { buildJudgePrompt, buildSystemPrompt, buildTurnPrompt, JUDGE_SYSTEM } from './prompt.js';
import { extractQuestion, parseJudgeVerdict } from './parse.js';
import type { GenerationContext, GeneratedTurn, LlmClient } from './llm.js';
import type { JudgeVerdict } from '../validation/premiseGuard.js';
import { proxyAwareFetch } from './proxyFetch.js';

const ENDPOINT = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-sonnet-4-5-20250929';

export interface AnthropicOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

export class AnthropicLlmClient implements LlmClient {
  readonly name = 'anthropic';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: AnthropicOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? DEFAULT_MODEL;
    this.fetchImpl = opts.fetchImpl ?? proxyAwareFetch;
  }

  private async complete(system: string, user: string, temperature: number): Promise<string> {
    const res = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 512,
        temperature,
        system,
        messages: [{ role: 'user', content: user }],
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`Anthropic API error ${res.status}: ${body.slice(0, 300)}`);
    }
    const data = (await res.json()) as { content?: Array<{ type?: string; text?: string }> };
    return (data.content ?? [])
      .filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text ?? '')
      .join('\n');
  }

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn> {
    const raw = await this.complete(buildSystemPrompt(ctx.context.gradeBand), buildTurnPrompt(ctx), 0.7);
    const question = extractQuestion(raw);
    if (question.length === 0) throw new Error('Anthropic returned empty question');
    return { question };
  }

  async judge(targetAnswer: string, question: string): Promise<JudgeVerdict> {
    const raw = await this.complete(JUDGE_SYSTEM, buildJudgePrompt(targetAnswer, question), 0);
    return parseJudgeVerdict(raw);
  }
}
