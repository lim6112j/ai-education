/**
 * OpenRouter 어댑터 (OpenAI 호환 chat/completions).
 * 생성은 질문 문장만, 판정은 JSON 한 개. 판정에는 낮은 temperature 를 쓴다.
 */

import { buildJudgePrompt, buildSystemPrompt, buildTurnPrompt, JUDGE_SYSTEM } from './prompt.js';
import { extractQuestion, parseJudgeVerdict } from './parse.js';
import type { GenerationContext, GeneratedTurn, LlmClient } from './llm.js';
import type { JudgeVerdict } from '../validation/premiseGuard.js';
import { proxyAwareFetch } from './proxyFetch.js';

export const OPENROUTER_DEFAULT_MODEL = 'glm-5.3-flash';
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

export interface OpenRouterOptions {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

export class OpenRouterLlmClient implements LlmClient {
  readonly name = 'openrouter';
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;

  constructor(opts: OpenRouterOptions) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? OPENROUTER_DEFAULT_MODEL;
    this.fetchImpl = opts.fetchImpl ?? proxyAwareFetch;
  }

  private async complete(system: string, user: string, temperature: number): Promise<string> {
    const res = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 512,
        temperature,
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
    if (data.error?.message) throw new Error(`OpenRouter API error: ${data.error.message.slice(0, 200)}`);
    return data.choices?.[0]?.message?.content ?? '';
  }

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn> {
    const raw = await this.complete(buildSystemPrompt(ctx.context.gradeBand), buildTurnPrompt(ctx), 0.7);
    const question = extractQuestion(raw);
    if (question.length === 0) throw new Error('OpenRouter returned empty question');
    return { question };
  }

  async judge(targetAnswer: string, question: string): Promise<JudgeVerdict> {
    const raw = await this.complete(JUDGE_SYSTEM, buildJudgePrompt(targetAnswer, question), 0);
    return parseJudgeVerdict(raw);
  }
}
