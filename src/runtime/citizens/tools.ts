import { type ReservationLedger, slotReservationKey } from "../jobs/reservations";
import { RESOURCE_TOOL, type ResourceCatalog } from "../resources";
import type { StockpileRegistry } from "../zones";
import type { Identity } from "./identity";
import type { Position } from "./position";

export const MAX_TOOL_DURABILITY = 24;
export type ToolWorkState = "notRequired" | "equipped" | "missingTool";

export interface ToolFetchContext {
  readonly stockpiles: StockpileRegistry;
  readonly resourceCatalog: ResourceCatalog;
  readonly reservations: ReservationLedger;
  readonly ownerJobId: number;
}

export function clampToolDurability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_TOOL_DURABILITY, Math.max(0, Math.trunc(value)));
}

export function hasUsableTool(identity: Pick<Identity, "toolDurability">): boolean {
  return clampToolDurability(identity.toolDurability) > 0;
}

export function resolveToolStateForWork(
  identity: Identity,
  position: Position,
  context: ToolFetchContext,
): ToolWorkState {
  identity.toolDurability = clampToolDurability(identity.toolDurability);
  if (identity.toolDurability > 0) return "equipped";
  return tryFetchFreshTool(identity, position, context) ? "equipped" : "missingTool";
}

export function consumeToolUse(identity: Identity, amount = 1): void {
  identity.toolDurability = clampToolDurability(identity.toolDurability - Math.max(0, Math.trunc(amount)));
}

export function tryFetchFreshTool(
  identity: Identity,
  position: Position,
  context: ToolFetchContext,
): boolean {
  const source = findToolSource(context, { x: position.tileX, y: position.tileY });
  if (!source) return false;
  const key = slotReservationKey(source.zoneId, source.slotIndex);
  if (!context.reservations.reserve(key, context.ownerJobId)) return false;
  const taken = context.stockpiles.take(source.zoneId, source.slotIndex, 1);
  context.reservations.release(key, context.ownerJobId);
  if (!taken || taken.resourceId !== RESOURCE_TOOL || taken.count !== 1) return false;
  identity.toolDurability = MAX_TOOL_DURABILITY;
  return true;
}

function findToolSource(
  context: ToolFetchContext,
  origin: { readonly x: number; readonly y: number },
): { zoneId: number; slotIndex: number; distance: number } | null {
  let best: { zoneId: number; slotIndex: number; distance: number } | null = null;
  for (const zone of context.stockpiles.all()) {
    for (let slotIndex = 0; slotIndex < zone.slots.length; slotIndex += 1) {
      const slot = zone.slots[slotIndex];
      const resourceId = slot?.resourceId;
      if (resourceId !== RESOURCE_TOOL || !slot || slot.count <= 0) continue;
      if (!context.resourceCatalog.isTool(resourceId)) continue;
      if (context.reservations.isReserved(slotReservationKey(zone.id, slotIndex))) continue;
      const tileX = zone.x + (slotIndex % zone.w);
      const tileY = zone.y + Math.trunc(slotIndex / zone.w);
      const distance = Math.abs(tileX - origin.x) + Math.abs(tileY - origin.y);
      if (!best || distance < best.distance || (distance === best.distance && (zone.id < best.zoneId || (zone.id === best.zoneId && slotIndex < best.slotIndex)))) {
        best = { zoneId: zone.id, slotIndex, distance };
      }
    }
  }
  return best;
}
