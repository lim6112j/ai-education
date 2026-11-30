import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { runGuardSuite, type GuardCase } from '../scripts/eval.js';

const CASES = (parse(readFileSync('tests/fixtures/eval-cases.yaml', 'utf8')) as GuardCase[]).filter(
  (c) => c.kind === 'guard',
);

describe('eval 가드 스위트 (스펙 §7)', () => {
  it('형식이 깨진 가드 케이스를 조용히 통과시키지 않는다', async () => {
    const result = await runGuardSuite([{ id: 'broken', kind: 'guard', conceptId: 'set' }]);
    expect(result.failed.some((f) => f.startsWith('broken'))).toBe(true);
  });

  it('픽스처 16건이 모두 기대대로 판정된다', async () => {
    const result = await runGuardSuite(CASES);
    expect(result.total).toBe(16);
    expect(result.failed).toEqual([]);
  });
});
