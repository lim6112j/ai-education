/**
 * 생성·판정 계약. 스펙 §5.3 step 6 / §5.4.
 *
 * 모델이 만드는 것은 **질문 문장 하나**뿐이다. 단·분류·인용 같은 메타데이터는
 * 이제 없다(그래프에서 채울 대상이 사라졌다). 판정은 같은 클라이언트의 다른
 * 메서드로 분리해, 테스트가 판정자만 stub 으로 갈아끼울 수 있게 한다.
 */

import type { Judge } from '../validation/premiseGuard.js';
import type { TurnContext } from '../retrieval/context.js';

/** 실천 14: 스캐폴딩 무브 3종 */
export type ScaffoldMove = '모범 제시' | '변형 유도' | '메타인지 코칭';

export interface GenerationContext {
  readonly context: TurnContext;
  /** 세션 내 턴 번호 (1부터). 같은 레벨이 반복될 때 문장 변형에 쓴다. */
  readonly turn: number;
  readonly childUtterance: string;
  readonly childClassification: { type: string; level: number };
  /** 이번 턴 목표 단 (학습자 단 + 1, 정체 시 학습자 단) */
  readonly targetLevel: number;
  readonly scaffoldMove: ScaffoldMove;
  readonly previousQuestion?: string;
}

export interface GeneratedTurn {
  readonly question: string;
}

/** 생성자이면서 판정자다. `Judge`를 만족하므로 가드에 그대로 넘길 수 있다. */
export interface LlmClient extends Judge {
  readonly name: string;
  generateQuestion(ctx: GenerationContext): Promise<GeneratedTurn>;
}
