import { describe, expect, it } from 'vitest';
import { OpenRouterLlmClient } from '../src/generation/openrouter.js';
import { buildTurnContext } from '../src/retrieval/context.js';
import { buildTestGraph } from './helpers.js';
import type { GenerationContext } from '../src/generation/llm.js';

const { graph, taxonomy } = buildTestGraph();
const context = buildTurnContext(graph, 'subset', 'learner-demo', taxonomy);
const ctx: GenerationContext = {
  context,
  turn: 1,
  childUtterance: '부분집합이 뭐야?',
  childClassification: { type: '회상', level: 1 },
  targetLevel: 2,
  scaffoldMove: '모범 제시',
};

const respond = (payload: unknown, status = 200): typeof fetch =>
  (async () => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } })) as typeof fetch;

function client(fetchImpl: typeof fetch): OpenRouterLlmClient {
  return new OpenRouterLlmClient({ apiKey: 'test', model: 'm', fetchImpl });
}

describe('OpenRouter 어댑터', () => {
  it('reasoning 모델이 토큰을 다 써서 빈 응답을 내면 truncated 로 알린다', async () => {
    const c = client(respond({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }));
    await expect(c.generateQuestion(ctx)).rejects.toThrow(/truncated/);
  });

  it('절단되면 더 큰 토큰 예산으로 한 번 재시도한다', async () => {
    const budgets: number[] = [];
    let call = 0;
    const fetchImpl = (async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      budgets.push(JSON.parse(String(init?.body)).max_tokens as number);
      call += 1;
      const payload =
        call === 1
          ? { choices: [{ message: { content: '' }, finish_reason: 'length' }] }
          : { choices: [{ message: { content: '공집합도 부분집합일까?' }, finish_reason: 'stop' }] };
      return new Response(JSON.stringify(payload), { status: 200 });
    }) as unknown as typeof fetch;

    await expect(client(fetchImpl).generateQuestion(ctx)).resolves.toEqual({ question: '공집합도 부분집합일까?' });
    expect(budgets).toHaveLength(2);
    expect(budgets[1]).toBeGreaterThan(budgets[0] ?? 0);
  });

  it('질문 문장이 오면 그대로 꺼낸다', async () => {
    const c = client(respond({ choices: [{ message: { content: '공집합도 부분집합일까?' }, finish_reason: 'stop' }] }));
    await expect(c.generateQuestion(ctx)).resolves.toEqual({ question: '공집합도 부분집합일까?' });
  });

  it('HTTP 오류는 상태 코드와 함께 던진다', async () => {
    const c = client(respond({ error: { message: 'rate limited' } }, 429));
    await expect(c.generateQuestion(ctx)).rejects.toThrow(/429|rate limited/);
  });

  it('판정 응답이 JSON이 아니면 던진다 (fail-closed 로 이어짐)', async () => {
    const c = client(respond({ choices: [{ message: { content: '괜찮아 보입니다' }, finish_reason: 'stop' }] }));
    await expect(c.judge('공집합은 모든 집합의 부분집합이다', '질문?')).rejects.toThrow();
  });
});
