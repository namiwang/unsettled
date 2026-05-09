export interface ReservationSnapshot {
  readonly key: string;
  readonly ownerJobId: number;
}

export class ReservationLedger {
  private readonly ownerByKey = new Map<string, number>();

  reserve(key: string, ownerJobId: number): boolean {
    const currentOwner = this.ownerByKey.get(key);
    if (currentOwner !== undefined && currentOwner !== ownerJobId) return false;
    this.ownerByKey.set(key, ownerJobId);
    return true;
  }

  release(key: string, ownerJobId: number): void {
    if (this.ownerByKey.get(key) === ownerJobId) this.ownerByKey.delete(key);
  }

  releaseOwner(ownerJobId: number): void {
    for (const [key, currentOwner] of this.ownerByKey) {
      if (currentOwner === ownerJobId) this.ownerByKey.delete(key);
    }
  }

  isReserved(key: string): boolean {
    return this.ownerByKey.has(key);
  }

  owner(key: string): number | null {
    return this.ownerByKey.get(key) ?? null;
  }

  countForZone(zoneId: number): number {
    const prefix = slotReservationKey(zoneId, "");
    let count = 0;
    for (const key of this.ownerByKey.keys()) {
      if (key.startsWith(prefix)) count += 1;
    }
    return count;
  }

  all(): ReservationSnapshot[] {
    return Array.from(this.ownerByKey.entries())
      .map(([key, ownerJobId]) => ({ key, ownerJobId }))
      .sort((leftReservation, rightReservation) =>
        leftReservation.key.localeCompare(rightReservation.key),
      );
  }

  restore(reservations: readonly ReservationSnapshot[]): void {
    this.clear();
    for (const reservation of [...reservations].sort((left, right) =>
      left.key.localeCompare(right.key),
    )) {
      this.ownerByKey.set(reservation.key, reservation.ownerJobId);
    }
  }

  clear(): void {
    this.ownerByKey.clear();
  }
}

export function createReservationLedger(): ReservationLedger {
  return new ReservationLedger();
}

export function nodeReservationKey(nodeId: number): string {
  return "node:" + nodeId;
}

export function looseItemReservationKey(looseItemId: number): string {
  return "loose:" + looseItemId;
}

export function slotReservationKey(zoneId: number, slotIndex: number | ""): string {
  return "slot:" + zoneId + ":" + slotIndex;
}

export function buildingMaterialReservationKey(buildingId: number, reservationId: number): string {
  return "building-material:" + buildingId + ":" + reservationId;
}

export function buildingLaborSlotReservationKey(buildingId: number, laborSlot: number): string {
  return "building-labor:" + buildingId + ":" + laborSlot;
}

export function buildingInventoryReservationKey(buildingId: number, resourceId: string): string {
  return "building-inventory:" + buildingId + ":" + resourceId;
}

export function buildingFuelReservationKey(buildingId: number): string {
  return "building-fuel:" + buildingId;
}

export function buildingWorkSlotReservationKey(buildingId: number, workSlot: number): string {
  return "building-work:" + buildingId + ":" + workSlot;
}

export function treatmentPatientReservationKey(citizenId: number): string {
  return "treatment-patient:" + citizenId;
}

export function fireBucketReservationKey(fireId: number): string {
  return "fire-bucket:" + fireId;
}
