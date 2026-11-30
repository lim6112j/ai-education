/**
 * 환경에 따라 클라이언트 선택. 우선순위 OpenRouter > Anthropic > Mock.
 * 모델 오버라이드: OPENROUTER_MODEL / ANTHROPIC_MODEL.
 */

import type { LlmClient } from './llm.js';
import { MockLlmClient } from './mockLlm.js';
import { OpenRouterLlmClient, OPENROUTER_DEFAULT_MODEL } from './openrouter.js';
import { AnthropicLlmClient } from './anthropic.js';

export function createLlmClient(env: Record<string, string | undefined> = process.env): LlmClient {
  const openRouterKey = env['OPENROUTER_API_KEY'];
  if (openRouterKey !== undefined && openRouterKey.length > 0) {
    return new OpenRouterLlmClient({
      apiKey: openRouterKey,
      model: env['OPENROUTER_MODEL'] ?? OPENROUTER_DEFAULT_MODEL,
    });
  }
  const anthropicKey = env['ANTHROPIC_API_KEY'];
  if (anthropicKey !== undefined && anthropicKey.length > 0) {
    const model = env['ANTHROPIC_MODEL'];
    return new AnthropicLlmClient(model === undefined ? { apiKey: anthropicKey } : { apiKey: anthropicKey, model });
  }
  return new MockLlmClient();
}
