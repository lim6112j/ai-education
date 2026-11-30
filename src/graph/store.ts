/**
 * 인메모리 프로퍼티 그래프 스토어.
 *
 * 플레이북의 Cypher 쿼리를 메서드 형태로 1:1 대응시킨 구현.
 * 프로토타입 단계에서는 서버 없이 동작하며, 저장소 경계(이 클래스의 공개 메서드)를
 * 통해 나중에 Neo4j 등 실제 프로퍼티 그래프로 교체 가능하다.
 */

import type { EdgeLabel, GraphEdge, GraphNode, NodeLabel, PropValue } from './types.js';

export class InMemoryGraph {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly edges: GraphEdge[] = [];
  private edgeSeq = 0;

  addNode(id: string, label: NodeLabel, props: Record<string, PropValue> = {}): GraphNode {
    const node: GraphNode = { id, label, props };
    this.nodes.set(id, node);
    return node;
  }

  addEdge(label: EdgeLabel, from: string, to: string, props: Record<string, PropValue> = {}): GraphEdge {
    if (!this.nodes.has(from)) throw new Error(`unknown from-node: ${from}`);
    if (!this.nodes.has(to)) throw new Error(`unknown to-node: ${to}`);
    const edge: GraphEdge = { id: `e${this.edgeSeq++}`, label, from, to, props };
    this.edges.push(edge);
    return edge;
  }

  getNode(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  /** 노드가 없으면 예외 — 시드 데이터 무결성 검증에도 사용 */
  mustNode(id: string): GraphNode {
    const n = this.nodes.get(id);
    if (!n) throw new Error(`node not found: ${id}`);
    return n;
  }

  nodesByLabel(label: NodeLabel): GraphNode[] {
    return [...this.nodes.values()].filter((n) => n.label === label);
  }

  allNodes(): GraphNode[] {
    return [...this.nodes.values()];
  }

  allEdges(): GraphEdge[] {
    return [...this.edges];
  }

  outEdges(nodeId: string, label?: EdgeLabel): GraphEdge[] {
    return this.edges.filter((e) => e.from === nodeId && (label === undefined || e.label === label));
  }

  inEdges(nodeId: string, label?: EdgeLabel): GraphEdge[] {
    return this.edges.filter((e) => e.to === nodeId && (label === undefined || e.label === label));
  }

  /** (a)-[:PREREQUISITE_OF*1..depth]->(b) 에 해당하는 선수 사슬 조회 */
  prerequisiteChain(conceptId: string, depth = 2): GraphNode[] {
    const result: GraphNode[] = [];
    const seen = new Set<string>([conceptId]);
    let frontier = [conceptId];
    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const id of frontier) {
        // 선수개념은 (pre)-[:PREREQUISITE_OF]->(concept) 이므로 inEdges 로 조회
        for (const e of this.inEdges(id, 'PREREQUISITE_OF')) {
          if (!seen.has(e.from)) {
            seen.add(e.from);
            const n = this.nodes.get(e.from);
            if (n) result.push(n);
            next.push(e.from);
          }
        }
      }
      frontier = next;
    }
    return result;
  }

  /** AT_LEVEL 관계 조회: (learner)-[at:AT_LEVEL {conceptId}]->(concept) */
  learnerLevel(learnerId: string, conceptId: string): number | undefined {
    const e = this.edges.find(
      (x) =>
        x.label === 'AT_LEVEL' &&
        x.from === learnerId &&
        x.props['conceptId'] === conceptId,
    );
    return e ? (e.props['level'] as number) : undefined;
  }

  /** AT_LEVEL 갱신(없으면 생성). 플레이북 실천 21 대응. */
  setLearnerLevel(learnerId: string, conceptId: string, level: number, now: string): void {
    const existing = this.edges.find(
      (x) => x.label === 'AT_LEVEL' && x.from === learnerId && x.props['conceptId'] === conceptId,
    );
    if (existing) {
      existing.props = { ...existing.props, level, updatedAt: now };
      return;
    }
    this.addEdge('AT_LEVEL', learnerId, conceptId, { conceptId, level, updatedAt: now });
  }

  /** 학습자의 모든 AT_LEVEL 현황 */
  learnerLevels(learnerId: string): Record<string, number> {
    const out: Record<string, number> = {};
    for (const e of this.outEdges(learnerId, 'AT_LEVEL')) {
      const cid = e.props['conceptId'];
      if (typeof cid === 'string') out[cid] = e.props['level'] as number;
    }
    return out;
  }
}
