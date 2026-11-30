import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { runGuardSuite, type GuardCase } from '../scripts/eval.js';

const CASES = (parse(readFileSync('tests/fixtures/eval-cases.yaml', 'utf8')) as GuardCase[]).filter(
  (c) => c.kind === 'guard',
);

describe('eval 가드 스위트 (스펙 §7)', () => {
  it('픽스처 16건이 모두 기대대로 판정된다', async () => {
    const result = await runGuardSuite(CASES);
    expect(result.total).toBe(16);
    expect(result.failed).toEqual([]);
  });
});
