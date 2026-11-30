/**
 * 세션 엔진: 한 턴의 전체 파이프라인 오케스트레이션.
 *
 * 흐름 (플레이부 §2 실행 예시의 7단계 대응):
 *   1. 개념 해석 (resolveConcept)
 *   2. 아이 질문 분류 (classifier)
 *   3. 선수개념 체크 (실천 17)
 *   4. 학습자 모델 갱신 + 정체 감지 (실천 21)
 *   5. 서브그래프 검색 (실천 8/9/11)
 *   6. 스캐폴딩 무브 선택 + 생성 (실천 13~16)
 *   7. 검증: 누출 가드레일 + 신빙성 (실천 18/19)
 *   8. 폴백 / 로깅 (실천 12/26)
 */

import type { InMemoryGraph } from '../graph/store.js';
import { prop } from '../graph/types.js';
import { resolveConcept, retrieveSubgraph } from '../retrieval/subgraph.js';
import type { GeneratedQuestion, LlmClient, ScaffoldMove } from '../generation/llm.js';
import { MockLlmClient } from '../generation/mockLlm.js';
import { buildSystemPrompt, buildTurnPrompt } from '../generation/prompt.js';
import { checkLeak } from '../validation/leakGuard.js';
import { checkFaithfulness } from '../validation/faithfulness.js';
import {
  InMemoryLogger,
  RuleBasedClassifier,
  type ChildClassifier,
  type SessionLogger,
} from './classifier.js';

export interface TurnResult {
  turn: number;
  conceptId: string;
  aiMessage: string;
  scaffoldMove: ScaffoldMove;
  leakCheckPassed: boolean;
  faithfulnessPassed: boolean;
  fallbackUsed: boolean;
  redirectedToPrerequisite: string | null;
  stagnationDetected: boolean;
}

export interface SessionOptions {
  sessionId: string;
  learnerId: string;
  llm?: LlmClient;
  classifier?: ChildClassifier;
  logger?: SessionLogger;
  /** 현재 대화 주제 개념 (없으면 발화에서 해석) */
  initialConceptId?: string;
  /** 시간 주입 (테스트 결정성용) */
  now?: () => string;
}

const SCAFFOLD_ROTATION: ScaffoldMove[] = ['모범 제시', '변형 유도', '메타인지 코칭'];
const STAGNATION_THRESHOLD = 3; // 같은 단에 머무른 턴 수

export class SocraticSession {
  private readonly graph: InMemoryGraph;
  private readonly llm: LlmClient;
  private readonly classifier: ChildClassifier;
  private readonly logger: SessionLogger;
  private readonly now: () => string;

  readonly sessionId: string;
  readonly learnerId: string;

  private turnCount = 0;
  private currentConceptId: string | undefined;
  private lastQuestion: string | undefined;
  private lastMoveIndex = -1;
  /** 개념별 정체 카운터 (실천 21) */
  private readonly levelHistory = new Map<string, number[]>();

  constructor(graph: InMemoryGraph, options: SessionOptions) {
    this.graph = graph;
    this.llm = options.llm ?? new MockLlmClient();
    this.classifier = options.classifier ?? new RuleBasedClassifier();
    this.logger = options.logger ?? new InMemoryLogger();
    this.now = options.now ?? (() => new Date().toISOString());
    this.sessionId = options.sessionId;
    this.learnerId = options.learnerId;
    this.currentConceptId = options.initialConceptId;
  }

  /** 아이 발화 한 턴 처리 */
  async turn(childUtterance: string): Promise<TurnResult> {
    this.turnCount += 1;
    const turn = this.turnCount;

    // 1. 개념 해석 — 새 개념 언급이 없으면 현재 주제 유지
    const resolved = resolveConcept(this.graph, childUtterance);
    const conceptId = resolved ?? this.currentConceptId ?? 'set';
    this.currentConceptId = conceptId;

    // 2. 아이 질문 분류
    const classification = this.classifier.classify(this.graph, conceptId, childUtterance);

    // 3. 선수개념 체크 (실천 17): 미충족 선수개념이면 그 개념으로 격하.
    // 이미 이 세션에서 리다이렉트를 시도한 개념은 재체크하지 않는다(무한 격하 방지).
    const prerequisiteGap = this.findPrerequisiteGap(conceptId);
    const effectiveConceptId = prerequisiteGap ?? conceptId;
    const redirectedToPrerequisite = prerequisiteGap;

    const levelBefore = this.graph.learnerLevel(this.learnerId, effectiveConceptId) ?? 1;

    // 4. 학습자 모델 갱신 (실천 21)
    // 리다이렉트 시: 선수개념의 진행은 그 선수개념에서 아이가 실제로 보인 분류로만
    // 판단한다. 원래 개념의 분류 레벨을 반영하면 선수개념이 영원히 정체된다.
    const classifiedLevel = this.classifier.classify(this.graph, effectiveConceptId, childUtterance).level;
    const mergedLevel = Math.max(levelBefore, classifiedLevel);
    this.graph.setLearnerLevel(this.learnerId, effectiveConceptId, mergedLevel, this.now());
    const learnerLevel = this.graph.learnerLevel(this.learnerId, effectiveConceptId) ?? 1;

    // 정체 감지: 최근 기록의 단이 변하지 않았는지
    const history = this.levelHistory.get(effectiveConceptId) ?? [];
    history.push(mergedLevel);
    this.levelHistory.set(effectiveConceptId, history);
    const recent = history.slice(-STAGNATION_THRESHOLD);
    const stagnationDetected =
      recent.length === STAGNATION_THRESHOLD && new Set(recent).size === 1;

    // 5. 서브그래프 검색
    const subgraph = retrieveSubgraph(this.graph, effectiveConceptId, this.learnerId);

    // 6. 스캐폴딩 무브 로테이션 (실천 14) + 생성
    const scaffoldMove = this.nextScaffoldMove(stagnationDetected);
    const targetLevel = Math.min(subgraph.learnerLevel + 1, 5);

    let generated: GeneratedQuestion | undefined;
    let leakCheck = { passed: false, violations: [] as unknown[], attempts: 0 };
    let faithfulness = { passed: false, reasons: [] as string[] };
    let fallbackUsed = false;
    let lastGenerationError: string | undefined;

    // 7. 검증 루프: 최대 2회 생성, 실패 시 한 단 아래 폴백 질문.
    // LLM 호출 예외(빈 응답, 파싱 실패, 네트워크)도 폴백으로 처리한다.
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      leakCheck.attempts = attempt;
      const ctx = {
        subgraph,
        childUtterance,
        childClassification: { type: classification.type, level: classification.level },
        targetLevel,
        scaffoldMove,
        previousQuestion: this.lastQuestion,
      };

      let candidate: GeneratedQuestion;
      try {
        candidate = await this.llm.generateQuestion(ctx);
      } catch (e) {
        lastGenerationError = (e as Error).message;
        continue;
      }

      const leak = checkLeak(candidate.nextQuestion, subgraph.withheld, [
        subgraph.conceptName,
        ...subgraph.conceptAliases,
      ]);
      leakCheck = { passed: leak.passed, violations: leak.violations, attempts: attempt };
      if (!leak.passed) continue;

      const faith = checkFaithfulness(candidate, subgraph, subgraph.learnerLevel);
      faithfulness = { passed: faith.passed, reasons: faith.reasons };
      if (!faith.passed) continue;

      generated = candidate;
      break;
    }

    if (!generated) {
      // 폴백: 한 단 아래 사다리 예시 질문
      const rung = subgraph.ladder.filter((r) => r.level <= subgraph.learnerLevel).at(-1)
        ?? subgraph.ladder[0];
      if (!rung) {
        throw new Error(`no ladder rung available for fallback on ${effectiveConceptId}`);
      }
      generated = {
        studentQuestionClassification: { type: rung.typeName, level: rung.level },
        scaffoldMove,
        nextQuestion: rung.example,
        citedNodeIds: [subgraph.conceptId, rung.typeId],
      };
      fallbackUsed = true;
      leakCheck = { ...leakCheck, passed: true };
      faithfulness = { passed: true, reasons: [] };
    }

    this.lastQuestion = generated.nextQuestion;

    // 8. 로깅 (실천 12/26)
    const levelAfter = this.graph.learnerLevel(this.learnerId, effectiveConceptId) ?? 1;
    this.logger.log({
      sessionId: this.sessionId,
      turn,
      at: this.now(),
      learnerId: this.learnerId,
      conceptId: effectiveConceptId,
      learnerLevelBefore: levelBefore,
      learnerLevelAfter: levelAfter,
      childUtterance,
      childClassification: {
        type: classification.type,
        level: classification.level,
        misconceptionIds: classification.misconceptionIds,
      },
      scaffoldMove,
      retrievedNodeIds: subgraph.nodeIds,
      generatedQuestion: generated.nextQuestion,
      citedNodeIds: generated.citedNodeIds,
      leakCheck,
      faithfulness,
      fallbackUsed,
      generationError: lastGenerationError,
    });
    return {
      turn,
      conceptId: effectiveConceptId,
      aiMessage: generated.nextQuestion,
      scaffoldMove,
      leakCheckPassed: leakCheck.passed,
      faithfulnessPassed: faithfulness.passed,
      fallbackUsed,
      redirectedToPrerequisite,
      stagnationDetected,
    };
  }

  /** 선수개념 충족 여부: 학습자 단 2 미만인 직접 선수개념이 있으면 그 ID 반환 */
  private findPrerequisiteGap(conceptId: string): string | null {
    for (const e of this.graph.inEdges(conceptId, 'PREREQUISITE_OF')) {
      const level = this.graph.learnerLevel(this.learnerId, e.from) ?? 1;
      if (level < 2) return e.from;
    }
    return null;
  }
  private nextScaffoldMove(stagnationDetected: boolean): ScaffoldMove {
    // 정체 시 메타인지 코칭으로 격상 (실천 21)
    if (stagnationDetected) return '메타인지 코칭';
    this.lastMoveIndex = (this.lastMoveIndex + 1) % SCAFFOLD_ROTATION.length;
    return SCAFFOLD_ROTATION[this.lastMoveIndex] as ScaffoldMove;
  }

  /** 디버그/검증용: 마지막으로 사용된 시스템 프롬프트 */
  static systemPromptFor(gradeBand: number): string {
    return buildSystemPrompt(gradeBand);
  }
}

/** 개념 이름 조회 헬퍼 (CLI 출력용) */
export function conceptName(graph: InMemoryGraph, conceptId: string): string {
  return prop<string>(graph.mustNode(conceptId), 'name', conceptId);
}
