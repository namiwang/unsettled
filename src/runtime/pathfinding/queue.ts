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
}

export class PathRequestQueue {
  private readonly pending: PathRequest[] = [];
  private sequence = 0;
  private admitted = 0;
  private serviced = 0;

  enqueue(request: Omit<PathRequest, "sequence">): void {
    this.removeCitizen(request.citizenId);
    this.pending.push({ ...request, sequence: this.sequence++ });
    this.pending.sort(compareRequests);
    this.admitted += 1;
  }

  drain(limit: number): PathRequest[] {
    const drained = this.pending.splice(0, Math.max(0, limit));
    this.serviced += drained.length;
    return drained;
  }

  removeCitizen(citizenId: number): void {
    for (let pendingIndex = this.pending.length - 1; pendingIndex >= 0; pendingIndex--) {
      if (this.pending[pendingIndex]?.citizenId === citizenId) this.pending.splice(pendingIndex, 1);
    }
  }

  depth(): number {
    return this.pending.length;
  }

  stats(): PathQueueStats {
    return { depth: this.pending.length, admitted: this.admitted, serviced: this.serviced };
  }

  clear(): void {
    this.pending.length = 0;
    this.sequence = 0;
    this.admitted = 0;
    this.serviced = 0;
  }
}

function compareRequests(left: PathRequest, right: PathRequest): number {
  if (left.citizenId !== right.citizenId) return left.citizenId - right.citizenId;
  return left.sequence - right.sequence;
}
