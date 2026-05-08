import type { Entity } from "@esengine/ecs-framework";

import type { ContentBundle } from "../../engine/content/schema";
import { Identity } from "../citizens/identity";
import type { ProfessionAssignmentSnapshot, ProfessionQuota } from "./types";

export class ProfessionAssignment {
  private quotas = new Map<string, ProfessionQuota>();
  private readonly bundle: ContentBundle;

  constructor(bundle: ContentBundle) {
    this.bundle = bundle;
    // Initialize quotas for all professions at 0
    for (const prof of bundle.professions) {
      if (prof.id === "profession.student") continue; // Skip lifecycle professions
      this.quotas.set(prof.id, {
        professionId: prof.id,
        target: 0,
        current: 0,
      });
    }
  }

  setQuota(professionId: string, target: number): void {
    const quota = this.quotas.get(professionId);
    if (!quota) return;
    quota.target = Math.max(0, target);
  }

  getQuota(professionId: string): ProfessionQuota | undefined {
    return this.quotas.get(professionId);
  }

  getAllQuotas(): readonly ProfessionQuota[] {
    return Array.from(this.quotas.values());
  }

  /**
   * Assign professions to adults deterministically.
   * Pass all adult entities sorted by stable id.
   * Quotas filled in definition order.
   * Lowering target demotes lowest-id assignees to laborer.
   */
  assignProfessions(adults: readonly Entity[]): void {
    // Reset current counts
    for (const quota of this.quotas.values()) {
      quota.current = 0;
    }

    // Count existing assignments
    const assignedCitizens = new Set<number>();
    for (const entity of adults) {
      const identity = entity.getComponent(Identity);
      if (!identity) continue;
      if (identity.professionId && identity.professionId !== "profession.laborer") {
        const quota = this.quotas.get(identity.professionId);
        if (quota && quota.current < quota.target) {
          quota.current++;
          assignedCitizens.add(identity.citizenId);
        } else {
          // Over quota or quota doesn't exist, demote to laborer
          identity.professionId = "profession.laborer";
        }
      }
    }

    // Assign unassigned citizens to unfilled quotas
    // Process professions in definition order (stable)
    const professions = this.bundle.professions.filter(
      (p: typeof this.bundle.professions[number]) => p.id !== "profession.student" && p.requiredAge === "adult",
    );

    for (const prof of professions) {
      const quota = this.quotas.get(prof.id);
      if (!quota || quota.current >= quota.target) continue;

      const needed = quota.target - quota.current;
      const unassigned = adults.filter((entity: Entity) => {
        const identity = entity.getComponent(Identity);
        return identity && !assignedCitizens.has(identity.citizenId);
      });

      for (let i = 0; i < needed && i < unassigned.length; i++) {
        const entity = unassigned[i]!;
        const identity = entity.getComponent(Identity)!;
        identity.professionId = prof.id;
        assignedCitizens.add(identity.citizenId);
        quota.current++;
      }
    }

    // Ensure remaining unassigned are laborers
    for (const entity of adults) {
      const identity = entity.getComponent(Identity);
      if (identity && !assignedCitizens.has(identity.citizenId)) {
        identity.professionId = "profession.laborer";
      }
    }
  }

  snapshot(): ProfessionAssignmentSnapshot {
    return {
      quotas: Array.from(this.quotas.values()),
    };
  }

  restore(snapshot: ProfessionAssignmentSnapshot): void {
    for (const quota of snapshot.quotas) {
      const existing = this.quotas.get(quota.professionId);
      if (existing) {
        existing.target = quota.target;
        existing.current = quota.current;
      }
    }
  }
}
