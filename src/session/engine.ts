/**
 * 세션 엔진: 한 턴의 파이프라인. 스펙 §5.3.
 *
 * 핵심은 "코치는 판정하지 않는다"이다. 아이가 이의를 제기해도, 아이가 목표 문장에
 * 도달해도 옳고 그름을 말하지 않고 검증·메타 질문만 낸다. 판정은 사람(교사 리뷰)의 몫이다.
 */

import type { InMemoryGraph } from '../graph/store.js';
import type { TaxonomyRecord } from '../graph/curriculum.js';
import { buildTurnContext, resolveConcept } from '../retrieval/context.js';
import { prop } from '../graph/types.js';
import { checkPremise } from '../validation/premiseGuard.js';
import { checkScope } from '../validation/scopeCheck.js';
import { detectChallenge, detectReachedTarget } from '../validation/childTarget.js';
import { MockLlmClient, templateQuestion } from '../generation/mockLlm.js';
import type { LlmClient, ScaffoldMove } from '../generation/llm.js';
import {
  InMemoryLogger,
  RuleBasedClassifier,
  type ChildClassifier,
  type PremiseLog,
  type SessionLogger,
} from './classifier.js';

export type FallbackReason =
  | 'premise_leak'
  | 'judge_unavailable'
  | 'scope'
  | 'unresolved'
  | 'generation_error'
  | null;

export interface TurnResult {
  readonly turn: number;
  readonly conceptId: string | null;
  readonly aiMessage: string;
  /** 개념 해석 실패 턴처럼 스캐폴딩 무브가 없는 경우 null */
  readonly scaffoldMove: ScaffoldMove | null;
  readonly premisePassed: boolean;
  readonly scopePassed: boolean;
  readonly fallbackUsed: boolean;
  readonly fallbackReason: FallbackReason;
  readonly stagnationDetected: boolean;
  readonly challengeRaised: boolean;
  readonly childReachedTarget: boolean;
}

export interface SessionOptions {
  sessionId: string;
  learnerId: string;
  taxonomy: TaxonomyRecord;
  llm?: LlmClient;
  classifier?: ChildClassifier;
  logger?: SessionLogger;
  now?: () => string;
}

const CHALLENGE_QUESTION = '그걸 어떻게 확인해 볼 수 있을까?';
const REACHED_QUESTION = '그걸 어떻게 알게 됐는지 말해 줄래?';

const SCAFFOLD_ROTATION: readonly ScaffoldMove[] = ['모범 제시', '변형 유도', '메타인지 코칭'];
const STAGNATION_THRESHOLD = 3;
const MAX_ATTEMPTS = 2;

export class SocraticSession {
  private readonly graph: InMemoryGraph;
  private readonly taxonomy: TaxonomyRecord;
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
  private readonly levelHistory = new Map<string, number[]>();

  constructor(graph: InMemoryGraph, options: SessionOptions) {
    this.graph = graph;
    this.taxonomy = options.taxonomy;
    this.llm = options.llm ?? new MockLlmClient();
    this.classifier = options.classifier ?? new RuleBasedClassifier();
    this.logger = options.logger ?? new InMemoryLogger();
    this.now = options.now ?? (() => new Date().toISOString());
    this.sessionId = options.sessionId;
    this.learnerId = options.learnerId;
  }

  async turn(childUtterance: string): Promise<TurnResult> {
    this.turnCount += 1;
    const turn = this.turnCount;
    const at = this.now();

    // 0. 이의 제기는 개념과 무관하게 먼저 처리한다 — "그거 틀린 것 같은데"에는
    //    개념 이름이 없으므로, 해석을 먼저 하면 이 경로가 죽는다.
    if (detectChallenge(childUtterance)) {
      return this.finish({
        turn, at, childUtterance, conceptId: this.currentConceptId ?? null,
        aiMessage: CHALLENGE_QUESTION, scaffoldMove: '메타인지 코칭',
        challengeRaised: true, childReachedTarget: false,
        stagnationDetected: false, fallbackUsed: false, fallbackReason: null,
        premisePassed: true, scopePassed: true,
        classification: this.classifier.classify(childUtterance),
        levelBefore: 0, levelAfter: 0, targetAnswer: '',
        premiseCheck: null,
      });
    }

    // 1. 개념 해석 — 없으면 이전 턴 개념을 유지, 그것도 없으면 확인 질문.
    const resolved = resolveConcept(this.graph, childUtterance);
    if (resolved !== undefined) this.currentConceptId = resolved;
    const conceptId = resolved ?? this.currentConceptId;
    const classification = this.classifier.classify(childUtterance);

    if (conceptId === undefined) {
      return this.finish({
        turn, at, childUtterance, conceptId: null,
        aiMessage: this.unresolvedQuestion(turn), scaffoldMove: null,
        challengeRaised: false, childReachedTarget: false,
        stagnationDetected: false, fallbackUsed: true, fallbackReason: 'unresolved',
        premisePassed: true, scopePassed: true,
        classification, levelBefore: 0, levelAfter: 0, targetAnswer: '', premiseCheck: null,
      });
    }

    const context = buildTurnContext(this.graph, conceptId, this.learnerId, this.taxonomy);
    const levelBefore = context.learnerLevel;

    // 2. 학습자 모델 갱신 + 정체 감지 (실천 21). 질문이 아닌 발화(level 0)는
    //    단을 올리지 않는다 — "몰라"로 단이 올라가면 이후 같은 질문만 반복된다.
    let levelAfter = levelBefore;
    let stagnationDetected = false;
    if (classification.level > 0) {
      // 한 번의 발화로 여러 단을 뛰지 않는다(한 번의 "왜"가 1→5를 만들었다).
      const mergedLevel = Math.max(levelBefore, Math.min(classification.level, levelBefore + 1));
      this.graph.setLearnerLevel(this.learnerId, conceptId, mergedLevel, at);
      levelAfter = this.graph.learnerLevel(this.learnerId, conceptId) ?? mergedLevel;

      // 정체는 래치가 아니라 사건이다: 발동하면 기록을 비워, 이후 매턴 같은 무브가
      // 반복되지 않게 한다(3턴 뒤에 다시 발동할 수 있다).
      const history = [...(this.levelHistory.get(conceptId) ?? []), mergedLevel];
      const recent = history.slice(-STAGNATION_THRESHOLD);
      stagnationDetected = recent.length === STAGNATION_THRESHOLD && new Set(recent).size === 1;
      this.levelHistory.set(conceptId, stagnationDetected ? [] : history);
    }

    // 3. 아이가 목표 문장에 도달했는가 — 판정하지 않고 메타 질문
    if (detectReachedTarget(childUtterance, context.targetAnswer, [context.conceptName, ...context.conceptAliases])) {
      return this.finish({
        turn, at, childUtterance, conceptId,
        aiMessage: REACHED_QUESTION, scaffoldMove: this.nextScaffoldMove(stagnationDetected),
        challengeRaised: false, childReachedTarget: true,
        stagnationDetected, fallbackUsed: false, fallbackReason: null,
        premisePassed: true, scopePassed: true,
        classification, levelBefore, levelAfter, targetAnswer: context.targetAnswer, premiseCheck: null,
      });
    }

    // 3.5 질문이 아닌 발화: 질문 형식을 모범으로 보여주고 단은 건드리지 않는다.
    if (classification.level === 0) {
      return this.finish({
        turn, at, childUtterance, conceptId,
        aiMessage: this.notAQuestionPrompt(context.conceptName, turn), scaffoldMove: '모범 제시',
        challengeRaised: false, childReachedTarget: false,
        stagnationDetected: false, fallbackUsed: false, fallbackReason: null,
        premisePassed: true, scopePassed: true,
        classification, levelBefore, levelAfter, targetAnswer: context.targetAnswer, premiseCheck: null,
      });
    }

    // 4. 생성 + 가드 (결정적 → 판정 → 범위)
    const scaffoldMove = this.nextScaffoldMove(stagnationDetected);
    const targetLevel = stagnationDetected
      ? context.learnerLevel
      : Math.min(context.learnerLevel + 1, 5);

    let question: string | undefined;
    let premiseCheck: PremiseLog | null = null;
    let scopeCheck = { passed: false, reasons: [] as string[] };
    let fallbackReason: FallbackReason = null;
    let generationError: string | undefined;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      let candidate: string;
      try {
        const generated = await this.llm.generateQuestion({
          context,
          turn,
          childUtterance,
          childClassification: classification,
          targetLevel,
          scaffoldMove,
          ...(this.lastQuestion === undefined ? {} : { previousQuestion: this.lastQuestion }),
        });
        candidate = generated.question;
      } catch (error) {
        generationError = error instanceof Error ? error.message : String(error);
        fallbackReason = 'generation_error';
        continue;
      }

      const premise = await checkPremise(candidate, context.targetAnswer, this.llm);
      premiseCheck = {
        deterministic: premise.deterministic,
        judge: premise.judge,
        unavailable: premise.unavailable,
        ...(premise.judgeError === undefined ? {} : { judgeError: premise.judgeError }),
      };
      if (!premise.passed) {
        fallbackReason = premise.unavailable ? 'judge_unavailable' : 'premise_leak';
        continue;
      }

      scopeCheck = checkScope(candidate, premise.judge);
      if (!scopeCheck.passed) {
        fallbackReason = 'scope';
        continue;
      }

      question = candidate;
      break;
    }

    const fallbackUsed = question === undefined;
    const aiMessage = question ?? templateQuestion(context.conceptName, context.learnerLevel, turn);
    this.lastQuestion = aiMessage;

    return this.finish({
      turn, at, childUtterance, conceptId,
      aiMessage, scaffoldMove,
      challengeRaised: false, childReachedTarget: false,
      stagnationDetected, fallbackUsed,
      fallbackReason: fallbackUsed ? fallbackReason : null,
      premisePassed: !fallbackUsed,
      scopePassed: !fallbackUsed,
      classification, levelBefore, levelAfter,
      targetAnswer: context.targetAnswer, premiseCheck,
      ...(generationError === undefined ? {} : { generationError }),
    });
  }

  /**
   * 개념을 못 잡았을 때의 확인 질문. 같은 문장을 계속 되풀이하면 코치가 멍청해 보이므로
   * 턴에 따라 변형하고, 두 번째부터는 실제 개념 이름을 후보로 제시한다.
   */
  private unresolvedQuestion(turn: number): string {
    const names = this.graph
      .nodesByLabel('Concept')
      .slice(0, 3)
      .map((node) => prop<string>(node, 'name', ''))
      .filter((name) => name.length > 0);
    const options = [
      '궁금한 낱말을 하나 말해 줄래?',
      names.length >= 2 ? `${names.join('이나 ')} 중에 궁금한 게 있어?` : '어떤 말이 궁금한지 다시 한 번 말해 줄래?',
      '방금 말한 것 중에 궁금한 낱말이 있었어?',
    ];
    return options[turn % options.length] ?? '궁금한 낱말을 하나 말해 줄래?';
  }

  /** 질문이 아닌 발화에 질문의 모양을 보여준다(실천 14 모범 제시). */
  private notAQuestionPrompt(conceptName: string, turn: number): string {
    const options = [
      `그럼 이렇게 물어보면 어때? "${conceptName}이 뭔지 궁금해" 처럼.`,
      `네가 궁금한 걸 "${conceptName}은 왜 그럴까"처럼 바꿔 말해 볼까?`,
      `"${conceptName}에 대해 더 알고 싶어"처럼 말해도 좋아. 무엇이 궁금해?`,
    ];
    return options[turn % options.length] ?? options[0] ?? '무엇이 궁금해?';
  }

  private nextScaffoldMove(stagnationDetected: boolean): ScaffoldMove {
    if (stagnationDetected) return '메타인지 코칭';
    this.lastMoveIndex = (this.lastMoveIndex + 1) % SCAFFOLD_ROTATION.length;
    return SCAFFOLD_ROTATION[this.lastMoveIndex] ?? '모범 제시';
  }

  private finish(input: {
    turn: number;
    at: string;
    childUtterance: string;
    conceptId: string | null;
    aiMessage: string;
    scaffoldMove: ScaffoldMove | null;
    challengeRaised: boolean;
    childReachedTarget: boolean;
    stagnationDetected: boolean;
    fallbackUsed: boolean;
    fallbackReason: FallbackReason;
    premisePassed: boolean;
    scopePassed: boolean;
    classification: { type: string; level: number };
    levelBefore: number;
    levelAfter: number;
    targetAnswer: string;
    premiseCheck: PremiseLog | null;
    generationError?: string;
  }): TurnResult {
    this.logger.log({
      sessionId: this.sessionId,
      turn: input.turn,
      at: input.at,
      learnerId: this.learnerId,
      conceptId: input.conceptId,
      learnerLevelBefore: input.levelBefore,
      learnerLevelAfter: input.levelAfter,
      childUtterance: input.childUtterance,
      childClassification: input.classification,
      scaffoldMove: input.scaffoldMove,
      generatedQuestion: input.aiMessage,
      targetAnswer: input.targetAnswer,
      premiseCheck: input.premiseCheck,
      scopeCheck: { passed: input.scopePassed, reasons: [] },
      fallbackUsed: input.fallbackUsed,
      fallbackReason: input.fallbackReason,
      ...(input.generationError === undefined ? {} : { generationError: input.generationError }),
      challenge: { raised: input.challengeRaised, resolved: false },
      childReachedTarget: input.childReachedTarget,
    });

    return {
      turn: input.turn,
      conceptId: input.conceptId,
      aiMessage: input.aiMessage,
      scaffoldMove: input.scaffoldMove,
      premisePassed: input.premisePassed,
      scopePassed: input.scopePassed,
      fallbackUsed: input.fallbackUsed,
      fallbackReason: input.fallbackReason,
      ...(input.generationError === undefined ? {} : { generationError: input.generationError }),
      stagnationDetected: input.stagnationDetected,
      challengeRaised: input.challengeRaised,
      childReachedTarget: input.childReachedTarget,
    };
  }
}
