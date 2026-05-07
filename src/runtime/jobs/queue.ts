import type { JobKind, JobSnapshot, PendingJobInput } from "./types";

export class JobQueue {
  private nextJobId = 1;
  private readonly jobsById = new Map<number, JobSnapshot>();

  enqueue(input: PendingJobInput): JobSnapshot {
    const job = {
      ...input,
      id: this.nextJobId++,
      status: "pending",
      claimedBy: null,
    } as JobSnapshot;
    this.jobsById.set(job.id, job);
    return job;
  }

  get(jobId: number): JobSnapshot | null {
    return this.jobsById.get(jobId) ?? null;
  }

  all(): JobSnapshot[] {
    return Array.from(this.jobsById.values()).sort((leftJob, rightJob) => leftJob.id - rightJob.id);
  }

  restore(jobs: readonly JobSnapshot[]): void {
    this.clear();
    let maxJobId = 0;
    for (const job of [...jobs].sort((left, right) => left.id - right.id)) {
      this.jobsById.set(job.id, { ...job } as JobSnapshot);
      maxJobId = Math.max(maxJobId, job.id);
    }
    this.nextJobId = maxJobId + 1;
  }

  active(): JobSnapshot[] {
    return this.all().filter((job) => job.status === "pending" || job.status === "claimed");
  }

  pending(): JobSnapshot[] {
    return this.all()
      .filter((job) => job.status === "pending")
      .sort(
        (leftJob, rightJob) => rightJob.priority - leftJob.priority || leftJob.id - rightJob.id,
      );
  }

  claim(jobId: number, citizenId: number): JobSnapshot | null {
    const job = this.jobsById.get(jobId);
    if (!job || job.status !== "pending") return null;
    const claimed = { ...job, status: "claimed", claimedBy: citizenId } as JobSnapshot;
    this.jobsById.set(jobId, claimed);
    return claimed;
  }

  complete(jobId: number): void {
    this.updateStatus(jobId, "done");
  }

  fail(jobId: number): void {
    this.updateStatus(jobId, "failed");
  }

  hasActive(predicate: (job: JobSnapshot) => boolean): boolean {
    return this.active().some(predicate);
  }

  count(kind?: JobKind, status?: JobSnapshot["status"]): number {
    return this.all().filter((job) => {
      if (kind !== undefined && job.kind !== kind) return false;
      if (status !== undefined && job.status !== status) return false;
      return true;
    }).length;
  }

  clear(): void {
    this.nextJobId = 1;
    this.jobsById.clear();
  }

  private updateStatus(jobId: number, status: JobSnapshot["status"]): void {
    const job = this.jobsById.get(jobId);
    if (!job) return;
    this.jobsById.set(jobId, { ...job, status } as JobSnapshot);
  }
}

export function createJobQueue(): JobQueue {
  return new JobQueue();
}
