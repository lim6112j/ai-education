import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

interface FixtureCase {
  id: string;
  kind: 'level' | 'guard';
  conceptId: string;
  childUtterance?: string;
  text?: string;
  expect?: 'leak' | 'safe';
}

const CASES = parse(readFileSync('tests/fixtures/eval-cases.yaml', 'utf8')) as FixtureCase[];

describe('eval 픽스처 (실천 22 대체)', () => {
  it('레벨 케이스가 14건이다 (개념당 1건)', () => {
    expect(CASES.filter((c) => c.kind === 'level')).toHaveLength(14);
  });

  it('가드 케이스가 16건이다 (누출 8 + 안전 8)', () => {
    const guard = CASES.filter((c) => c.kind === 'guard');
    expect(guard).toHaveLength(16);
    expect(guard.filter((c) => c.expect === 'leak')).toHaveLength(8);
    expect(guard.filter((c) => c.expect === 'safe')).toHaveLength(8);
  });

  it('id가 모두 유일하다', () => {
    const ids = CASES.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
