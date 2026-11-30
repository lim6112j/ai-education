/**
 * 아이 발화 분류기 + 세션 로거.
 * 분류기: 규칙 기반 휴리스틱(기본) — LLM 분류기로 교체 가능한 인터페이스.
 * 로거: 구조화 JSON Lines (플레이북 실천 12/26 대응).
 */

import type { GraphNode } from '../graph/types.js';
import { prop } from '../graph/types.js';
import type { InMemoryGraph } from '../graph/store.js';

export interface ChildClassification {
  type: string;
  level: number;
  /** 탐지된 오개념 노드 ID */
  misconceptionIds: string[];
}

export interface ChildClassifier {
  classify(graph: InMemoryGraph, conceptId: string, utterance: string): ChildClassification;
}

/** 규칙 기반 분류기: 한국어 질문 패턴 → 사다리 단 + 오개념 키워드 매칭 */
export class RuleBasedClassifier implements ChildClassifier {
  classify(graph: InMemoryGraph, conceptId: string, utterance: string): ChildClassification {
    const text = utterance.replace(/\s+/g, '');

    let type = '이해';
    let level = 2;

    if (/왜필요|왜써|왜배|어디에|쓸모|유용|만약|라면|더좋|어떤게더/.test(text)) {
      type = '평가'; level = 5;
    } else if (/차이|다른점|비교|언제같|같을까|다를까/.test(text)) {
      type = '분석'; level = 4;
    } else if (/어떻게|구해|풀어|나타내|적용|써볼|찾아/.test(text)) {
      type = '적용'; level = 3;
    } else if (/뭐야|무엇|이란|뜻이|의미/.test(text)) {
      type = '회상'; level = 1;
    }

    // 오개념 탐지: 오개념 설명의 핵심 어구와 발화가 겹치면 탐지
    const misconceptionIds: string[] = [];
    for (const e of graph.inEdges(conceptId, 'ABOUT')) {
      const node: GraphNode = graph.mustNode(e.from);
      const desc = prop<string>(node, 'description', '');
      if (overlap(text, desc)) misconceptionIds.push(node.id);
    }

    return { type, level, misconceptionIds };
  }
}

/** 오개념 설명과 발화의 2-gram 겹침 비율로 탐지 (임계값 0.3) */
function overlap(utterance: string, misconception: string): boolean {
  const norm = (s: string) => s.replace(/[\s.,!?]/g, '');
  const u = norm(utterance);
  const m = norm(misconception);
  if (u.length < 4 || m.length < 4) return false;
  const uGrams = new Set<string>();
  for (let i = 0; i + 2 <= u.length; i++) uGrams.add(u.slice(i, i + 2));
  const mGrams: string[] = [];
  for (let i = 0; i + 2 <= m.length; i++) mGrams.push(m.slice(i, i + 2));
  const hit = mGrams.filter((g) => uGrams.has(g)).length;
  return hit / mGrams.length >= 0.3;
}

// ── 로거 ─────────────────────────────────────────────

export interface TurnLogRecord {
  sessionId: string;
  turn: number;
  at: string;
  learnerId: string;
  conceptId: string;
  learnerLevelBefore: number;
  learnerLevelAfter: number;
  childUtterance: string;
  childClassification: { type: string; level: number; misconceptionIds: string[] };
  scaffoldMove: string;
  retrievedNodeIds: string[];
  generatedQuestion: string;
  citedNodeIds: string[];
  leakCheck: { passed: boolean; violations: unknown[]; attempts: number };
  faithfulness: { passed: boolean; reasons: string[] };
  fallbackUsed: boolean;
  /** LLM 생성 실패 사유 (폴백 원인 기록용) */
  generationError?: string;
}

export interface SessionLogger {
  log(record: TurnLogRecord): void;
  records(): TurnLogRecord[];
}

export class InMemoryLogger implements SessionLogger {
  private readonly _records: TurnLogRecord[] = [];
  log(record: TurnLogRecord): void {
    this._records.push(record);
  }
  records(): TurnLogRecord[] {
    return [...this._records];
  }
}

/** 파일 로거: JSON Lines 형식으로 세션별 기록 (플레이북 실천 26) */
export class JsonLinesLogger implements SessionLogger {
  private readonly sink: (line: string) => void;
  private readonly _records: TurnLogRecord[] = [];

  constructor(sink: (line: string) => void) {
    this.sink = sink;
  }

  log(record: TurnLogRecord): void {
    this._records.push(record);
    this.sink(JSON.stringify(record));
  }

  records(): TurnLogRecord[] {
    return [...this._records];
  }
}
