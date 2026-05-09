import { createObjectPool, type ObjectPool } from "../../engine/util/pool";
import type { TilePoint } from "./output";

export type PathRequestReason = "command" | "stuck-repath";

export interface PathRequest {
  readonly citizenId: number;
  readonly from: TilePoint;
  readonly target: TilePoint;
  readonly reason: PathRequestReason;
  readonly sequence: number;
}

export interface PathQueueStats {
  readonly depth: number;
  readonly admitted: number;
  readonly serviced: number;
  readonly poolRetained: number;
}

export class PathRequestQueue {
  private readonly pending: MutablePathRequest[] = [];
  private readonly requestPool: ObjectPool<MutablePathRequest> =
    createObjectPool<MutablePathRequest>({
      create: () => ({
        citizenId: 0,
        from: { x: 0, y: 0 },
        target: { x: 0, y: 0 },
        reason: "command",
        sequence: 0,
      }),
      reset: (request) => {
        request.citizenId = 0;
        request.from.x = 0;
        request.from.y = 0;
        request.target.x = 0;
        request.target.y = 0;
        request.reason = "command";
        request.sequence = 0;
      },
      maxRetained: 4096,
    });
  private sequence = 0;
  private admitted = 0;
  private serviced = 0;

  enqueue(request: Omit<PathRequest, "sequence">): void {
    this.removeCitizen(request.citizenId);
    const pooled = this.requestPool.acquire();
    pooled.citizenId = request.citizenId;
    pooled.from.x = request.from.x;
    pooled.from.y = request.from.y;
    pooled.target.x = request.target.x;
    pooled.target.y = request.target.y;
    pooled.reason = request.reason;
    pooled.sequence = this.sequence++;
    this.pending.push(pooled);
    this.pending.sort(compareRequests);
    this.admitted += 1;
  }

  drain(limit: number): PathRequest[] {
    const drained = this.pending.splice(0, Math.max(0, limit));
    this.serviced += drained.length;
    return drained;
  }

  release(request: PathRequest): void {
    this.requestPool.release(request as MutablePathRequest);
  }

  removeCitizen(citizenId: number): void {
    for (let pendingIndex = this.pending.length - 1; pendingIndex >= 0; pendingIndex--) {
      const request = this.pending[pendingIndex];
      if (request?.citizenId === citizenId) {
        this.pending.splice(pendingIndex, 1);
        this.requestPool.release(request);
      }
    }
  }

  depth(): number {
    return this.pending.length;
  }

  stats(): PathQueueStats {
    return {
      depth: this.pending.length,
      admitted: this.admitted,
      serviced: this.serviced,
      poolRetained: this.requestPool.stats().retained,
    };
  }

  clear(): void {
    for (const request of this.pending) this.requestPool.release(request);
    this.pending.length = 0;
    this.sequence = 0;
    this.admitted = 0;
    this.serviced = 0;
  }
}

interface MutablePathRequest {
  citizenId: number;
  readonly from: { x: number; y: number };
  readonly target: { x: number; y: number };
  reason: PathRequestReason;
  sequence: number;
}

function compareRequests(left: PathRequest, right: PathRequest): number {
  if (left.citizenId !== right.citizenId) return left.citizenId - right.citizenId;
  return left.sequence - right.sequence;
}
