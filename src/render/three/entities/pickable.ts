import type { Intersection, Object3D } from "three";

import type { PickedEntity, PickedEntityKind } from "../../picking";

const PICK_ENTRIES_KEY = "__unsettledPickEntries";

export interface ThreeEntityPickEntry extends PickedEntity {
  readonly kind: PickedEntityKind;
}

export interface ThreePickableObject extends Object3D {
  readonly userData: {
    [PICK_ENTRIES_KEY]?: readonly ThreeEntityPickEntry[];
  };
}

export function setThreePickEntries(
  object: Object3D,
  entries: readonly ThreeEntityPickEntry[],
): void {
  (object as ThreePickableObject).userData[PICK_ENTRIES_KEY] = entries;
}

export function threePickEntryForIntersection(
  intersection: Intersection,
): ThreeEntityPickEntry | null {
  const entries = (intersection.object as ThreePickableObject).userData[PICK_ENTRIES_KEY];
  if (!entries) return null;
  const instanceId = intersection.instanceId;
  if (instanceId === undefined) return entries[0] ?? null;
  return entries[instanceId] ?? null;
}
