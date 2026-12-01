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

  private async complete(
    system: string,
    user: string,
    temperature: number,
    maxTokens: number,
  ): Promise<{ content: string; finishReason: string }> {
    const res = await this.fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        max_tokens: maxTokens,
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
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      error?: { message?: string };
    };
    if (data.error?.message) throw new Error(`OpenRouter API error: ${data.error.message.slice(0, 200)}`);
    const choice = data.choices?.[0];
    return {
      content: choice?.message?.content ?? '',
      finishReason: choice?.finish_reason ?? '',
    };
  }

  // reasoning 모델(glm 등)은 추론에 토큰을 먼저 쓴다. 512 로는 추론만 하다 끝나
  // 본문이 비는 일이 생기므로 예산을 넉넉히 준다.
  private static readonly GENERATE_TOKENS = 1600;
  private static readonly JUDGE_TOKENS = 1200;

  /** 한 번의 생성 시도. 절단 여부를 호출자가 판단할 수 있게 finish_reason 도 돌려준다. */
  private async requestQuestion(
    ctx: GenerationContext,
    maxTokens: number,
  ): Promise<{ question: string; finishReason: string }> {
    const { content, finishReason } = await this.complete(
      buildSystemPrompt(ctx.context.gradeBand),
      buildTurnPrompt(ctx),
      0.7,
      maxTokens,
    );
    return { question: extractQuestion(content), finishReason };
  }

  async generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn> {
    const first = await this.requestQuestion(ctx, OpenRouterLlmClient.GENERATE_TOKENS);
    if (first.question.length > 0) return { question: first.question };

    // reasoning 모델은 추론이 길어지면 본문 전에 예산을 다 쓴다. 절단이면 예산을
    // 두 배로 올려 한 번만 재시도한다(엔진 재시도와 별개로, 원인을 고치는 쪽).
    if (first.finishReason === 'length') {
      const retry = await this.requestQuestion(ctx, OpenRouterLlmClient.GENERATE_TOKENS * 2);
      if (retry.question.length > 0) return { question: retry.question };
      throw new Error(
        `OpenRouter truncated before emitting a question (finish_reason=${retry.finishReason})`,
      );
    }

    throw new Error('OpenRouter returned empty question');
  }

  async judge(targetAnswer: string, question: string): Promise<JudgeVerdict> {
    const ask = async (maxTokens: number): Promise<{ content: string; finishReason: string }> =>
      this.complete(JUDGE_SYSTEM, buildJudgePrompt(targetAnswer, question), 0, maxTokens);

    const first = await ask(OpenRouterLlmClient.JUDGE_TOKENS);
    if (first.content.trim().length > 0) return parseJudgeVerdict(first.content);

    // 판정도 reasoning 모델에서 절단된다. 절단이면 예산을 늘려 한 번 재시도.
    if (first.finishReason === 'length') {
      const retry = await ask(OpenRouterLlmClient.JUDGE_TOKENS * 2);
      if (retry.content.trim().length > 0) return parseJudgeVerdict(retry.content);
      throw new Error(`judge truncated (finish_reason=${retry.finishReason})`);
    }

    throw new Error('judge returned empty content');
  }
}
