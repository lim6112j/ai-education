/**
 * 아이 발화 분류기 + 세션 로거.
 *
 * 오개념 대조는 사라졌다(오개념 노드가 데이터에서 제거됨). 남은 것은 규칙 기반
 * 질문 수준 분류와, 스펙 §5.7 의 로그 스키마이다.
 */

export interface ChildClassification {
  readonly type: string;
  readonly level: number;
}

export interface ChildClassifier {
  classify(utterance: string): ChildClassification;
}

/** 질문으로 볼 만한 표지. 없으면 "질문 아님"(level 0) — 단을 올리면 안 된다. */
const QUESTION_MARKERS = /[?？]|뭐|무엇|왜|어떻게|어떤|어디|언제|누구|얼마|몇|무슨|어느|까$|지$|나$|가$|냐$/;

/** 한국어 질문 패턴 → 품질 수준(1~5). LLM 분류기로 교체 가능한 인터페이스. */
export class RuleBasedClassifier implements ChildClassifier {
  classify(utterance: string): ChildClassification {
    const text = utterance.replace(/\s+/g, '');

    // "몰라", "바보", "말했자나" 같은 발화를 이해(2)로 세면 단이 올라가고
    // 이후 같은 메타 질문만 반복된다. 질문이 아니면 level 0.
    if (!QUESTION_MARKERS.test(text)) return { type: '질문 아님', level: 0 };

    if (/왜필요|왜써|왜배|어디에|쓸모|유용|만약|라면|더좋|어떤게더/.test(text)) {
      return { type: '평가', level: 5 };
    }
    if (/차이|다른점|비교|언제같|같을까|다를까/.test(text)) {
      return { type: '분석', level: 4 };
    }
    if (/어떻게|구해|풀어|나타내|적용|써볼|찾아/.test(text)) {
      return { type: '적용', level: 3 };
    }
    if (/뭐야|무엇|이란|뜻이|의미/.test(text)) {
      return { type: '회상', level: 1 };
    }
    return { type: '이해', level: 2 };
  }
}

// ── 로거 (스펙 §5.7) ─────────────────────────────────────────────

export interface PremiseLog {
  deterministic: { passed: boolean; rule: string | null; matched: string | null };
  judge: { leaks: boolean; reason: string; quotedSpan: string; onTopic: boolean } | null;
  unavailable: boolean;
  judgeError?: string;
}

export interface TurnLogRecord {
  sessionId: string;
  turn: number;
  at: string;
  learnerId: string;
  conceptId: string | null;
  learnerLevelBefore: number;
  learnerLevelAfter: number;
  childUtterance: string;
  childClassification: ChildClassification;
  scaffoldMove: string | null;
  generatedQuestion: string;
  /** 가드가 무엇과 대조했는지 — 나중에 차단 사유를 재현하려면 필수 */
  targetAnswer: string;
  premiseCheck: PremiseLog | null;
  scopeCheck: { passed: boolean; reasons: string[] };
  fallbackUsed: boolean;
  fallbackReason: string | null;
  /** 생성 호출이 실패한 사유 (truncated/HTTP 오류 등) — 폴백 원인 추적용 */
  generationError?: string;
  challenge: { raised: boolean; resolved: boolean };
  childReachedTarget: boolean;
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

/** 파일 로거: JSON Lines (실천 26) */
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
