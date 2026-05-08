export interface ResourceLimitLineSnapshot {
  readonly resourceId: string;
  readonly cap: number | null;
}

export interface ResourceLimitStateSnapshot {
  readonly limits: readonly ResourceLimitLineSnapshot[];
}

export interface ResourceLimitStatusSnapshot extends ResourceLimitLineSnapshot {
  readonly total: number;
  readonly atLimit: boolean;
}

export class ResourceLimits {
  private readonly limits = new Map<string, number | null>();

  set(resourceId: string, cap: number | null): void {
    if (resourceId.length === 0) return;
    if (cap === null || !Number.isFinite(cap)) {
      this.limits.delete(resourceId);
      return;
    }
    this.limits.set(resourceId, Math.max(0, Math.trunc(cap)));
  }

  cap(resourceId: string): number | null {
    return this.limits.get(resourceId) ?? null;
  }

  canAdd(resourceId: string, count: number, total: number): boolean {
    const cap = this.cap(resourceId);
    if (cap === null) return true;
    return Math.max(0, Math.trunc(total)) + Math.max(0, Math.trunc(count)) <= cap;
  }

  isAtLimit(resourceId: string, total: number): boolean {
    const cap = this.cap(resourceId);
    return cap !== null && Math.max(0, Math.trunc(total)) >= cap;
  }

  snapshot(): ResourceLimitStateSnapshot {
    return {
      limits: Array.from(this.limits.entries())
        .map(([resourceId, cap]) => ({ resourceId, cap }))
        .sort((left, right) => left.resourceId.localeCompare(right.resourceId)),
    };
  }

  status(
    resourceIds: readonly string[],
    totalFor: (resourceId: string) => number,
  ): ResourceLimitStatusSnapshot[] {
    const ids = new Set(resourceIds);
    for (const resourceId of this.limits.keys()) ids.add(resourceId);
    return Array.from(ids)
      .sort((left, right) => left.localeCompare(right))
      .map((resourceId) => {
        const total = Math.max(0, Math.trunc(totalFor(resourceId)));
        const cap = this.cap(resourceId);
        return { resourceId, cap, total, atLimit: cap !== null && total >= cap };
      });
  }

  restore(snapshot: ResourceLimitStateSnapshot | null | undefined): void {
    this.limits.clear();
    for (const line of snapshot?.limits ?? []) this.set(line.resourceId, line.cap);
  }
}

export function createResourceLimits(snapshot?: ResourceLimitStateSnapshot): ResourceLimits {
  const limits = new ResourceLimits();
  limits.restore(snapshot);
  return limits;
}
