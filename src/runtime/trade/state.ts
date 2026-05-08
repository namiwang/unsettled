import type { TraderGoodDef } from "../../engine/content/schema";
import type { Rng } from "../../engine/rng";
import type { BuildingSnapshot } from "../buildings";
import type { NotificationCenter } from "../citizens/notifications";
import {
  createEventScheduler,
  type EventScheduler,
  type ScheduledEventSnapshot,
} from "../scheduler";
import type { TradeCatalog } from "./catalog";

export const TRADE_DOCK_TAG = "trader-dock";

const MERCHANT_ARRIVAL_EVENT = "merchantArrival";

export interface CropUnlockSnapshot {
  readonly id: string;
  readonly name: string;
}

export interface TradeOfferSnapshot {
  readonly goodId: string;
  readonly resourceId: string;
  readonly count: number;
  readonly availableCount: number;
  readonly offerResourceId: string;
  readonly offerCount: number;
  readonly unlockCrop: CropUnlockSnapshot | null;
  readonly livestock: boolean;
}

export interface MerchantVisitSnapshot {
  readonly id: number;
  readonly traderId: string;
  readonly name: string;
  readonly dockBuildingId: number;
  readonly arrivalTick: number;
  readonly leaveTick: number;
  readonly goods: readonly TradeOfferSnapshot[];
}

export interface TradeResultSnapshot {
  readonly id: number;
  readonly ok: boolean;
  readonly tick: number;
  readonly message: string;
}

export interface TradeStateSnapshot {
  readonly scheduler: readonly ScheduledEventSnapshot[];
  readonly merchants: readonly MerchantVisitSnapshot[];
  readonly unlockedCrops: readonly CropUnlockSnapshot[];
  readonly lastResult: TradeResultSnapshot | null;
  readonly nextMerchantId: number;
  readonly nextResultId: number;
}

export interface TradeCommandInput {
  readonly merchantId: number;
  readonly goodId: string;
}

interface TradeUpdateContext {
  readonly tick: number;
  readonly buildings: readonly BuildingSnapshot[];
  readonly rng: Rng;
  readonly notifications?: NotificationCenter | null;
}

interface TradeExecutionContext {
  readonly tick: number;
  readonly countResource: (resourceId: string) => number;
  readonly takeResource: (resourceId: string, count: number) => boolean;
  readonly canStoreDock: (dockBuildingId: number, resourceId: string, count: number) => boolean;
  readonly storeDock: (dockBuildingId: number, resourceId: string, count: number) => boolean;
  readonly notifications?: NotificationCenter | null;
}

export const EMPTY_TRADE_STATE: TradeStateSnapshot = {
  scheduler: [],
  merchants: [],
  unlockedCrops: [],
  lastResult: null,
  nextMerchantId: 1,
  nextResultId: 1,
};

export class TradeManager {
  private scheduler: EventScheduler;
  private merchants: MerchantVisitSnapshot[] = [];
  private unlockedCrops: CropUnlockSnapshot[] = [];
  private lastResult: TradeResultSnapshot | null = null;
  private nextMerchantId = 1;
  private nextResultId = 1;

  constructor(
    private readonly catalog: TradeCatalog,
    snapshot: TradeStateSnapshot = EMPTY_TRADE_STATE,
  ) {
    this.scheduler = createEventScheduler(snapshot.scheduler);
    this.restore(snapshot);
  }

  update(context: TradeUpdateContext): void {
    this.departExpired(context.tick, context.notifications ?? null);
    this.ensureArrivalScheduled(context.tick, context.buildings);
    for (const event of this.scheduler.due(context.tick)) {
      if (event.kind !== MERCHANT_ARRIVAL_EVENT || !event.payload) continue;
      this.arrive(event.payload, context);
      this.scheduleNextArrival(
        event.payload,
        event.targetTick + this.arrivalInterval(event.payload),
      );
    }
  }

  executeTrade(input: TradeCommandInput, context: TradeExecutionContext): boolean {
    const merchantIndex = this.merchants.findIndex((merchant) => merchant.id === input.merchantId);
    const merchant = merchantIndex >= 0 ? this.merchants[merchantIndex]! : null;
    if (!merchant) {
      this.setResult(
        false,
        context.tick,
        "Merchant is no longer docked",
        context.notifications ?? null,
      );
      return false;
    }
    const goodIndex = merchant.goods.findIndex((good) => good.goodId === input.goodId);
    const good = goodIndex >= 0 ? merchant.goods[goodIndex]! : null;
    if (!good || good.availableCount <= 0) {
      this.setResult(false, context.tick, "That cargo is sold out", context.notifications ?? null);
      return false;
    }
    const available = context.countResource(good.offerResourceId);
    if (available < good.offerCount) {
      this.setResult(
        false,
        context.tick,
        "Not enough " +
          resourceLabel(good.offerResourceId) +
          " (need " +
          good.offerCount +
          ", have " +
          available +
          ")",
        context.notifications ?? null,
      );
      return false;
    }
    if (!context.canStoreDock(merchant.dockBuildingId, good.resourceId, good.count)) {
      this.setResult(
        false,
        context.tick,
        "Trader dock storage is full",
        context.notifications ?? null,
      );
      return false;
    }
    if (!context.takeResource(good.offerResourceId, good.offerCount)) {
      this.setResult(
        false,
        context.tick,
        "Could not gather the offered goods",
        context.notifications ?? null,
      );
      return false;
    }
    if (!context.storeDock(merchant.dockBuildingId, good.resourceId, good.count)) {
      this.setResult(
        false,
        context.tick,
        "Trader dock storage is full",
        context.notifications ?? null,
      );
      return false;
    }

    const updatedGood: TradeOfferSnapshot = {
      ...good,
      availableCount: Math.max(0, good.availableCount - good.count),
    };
    const updatedMerchant: MerchantVisitSnapshot = {
      ...merchant,
      goods: merchant.goods.map((line, index) => (index === goodIndex ? updatedGood : line)),
    };
    this.merchants = this.merchants.map((entry, index) =>
      index === merchantIndex ? updatedMerchant : entry,
    );
    if (good.unlockCrop) this.unlockCrop(good.unlockCrop);
    this.setResult(
      true,
      context.tick,
      "Traded " +
        good.offerCount +
        " " +
        resourceLabel(good.offerResourceId) +
        " for " +
        good.count +
        " " +
        resourceLabel(good.resourceId),
      context.notifications ?? null,
    );
    return true;
  }

  cropOptions(): readonly CropUnlockSnapshot[] {
    return [{ id: "crop.grain", name: "Grain" }, ...this.unlockedCrops].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }

  snapshot(): TradeStateSnapshot {
    return {
      scheduler: this.scheduler.snapshot(),
      merchants: this.merchants
        .map((merchant) => ({ ...merchant, goods: [...merchant.goods].sort(compareGoods) }))
        .sort((left, right) => left.arrivalTick - right.arrivalTick || left.id - right.id),
      unlockedCrops: [...this.unlockedCrops].sort(compareCrops),
      lastResult: this.lastResult ? { ...this.lastResult } : null,
      nextMerchantId: this.nextMerchantId,
      nextResultId: this.nextResultId,
    };
  }

  restore(snapshot: TradeStateSnapshot | null | undefined): void {
    const state = snapshot ?? EMPTY_TRADE_STATE;
    this.scheduler = createEventScheduler(state.scheduler ?? []);
    this.merchants = normalizeMerchants(state.merchants ?? []);
    this.unlockedCrops = normalizeCrops(state.unlockedCrops ?? []);
    this.lastResult = state.lastResult ? { ...state.lastResult } : null;
    this.nextMerchantId = Math.max(
      state.nextMerchantId ?? 1,
      this.merchants.reduce((maxId, merchant) => Math.max(maxId, merchant.id), 0) + 1,
    );
    this.nextResultId = Math.max(1, state.nextResultId ?? (state.lastResult?.id ?? 0) + 1);
  }

  private ensureArrivalScheduled(tick: number, buildings: readonly BuildingSnapshot[]): void {
    const trader = this.catalog.first();
    if (!trader || !findDock(buildings)) return;
    if (this.scheduler.has(MERCHANT_ARRIVAL_EVENT)) return;
    this.scheduleNextArrival(
      trader.id,
      nextArrivalTick(tick, trader.firstArrivalTick, trader.arrivalIntervalTicks),
    );
  }

  private scheduleNextArrival(traderId: string, targetTick: number): void {
    if (!this.catalog.get(traderId)) return;
    this.scheduler.schedule(MERCHANT_ARRIVAL_EVENT, targetTick, traderId);
  }

  private arrivalInterval(traderId: string): number {
    return this.catalog.get(traderId)?.arrivalIntervalTicks ?? 1;
  }

  private arrive(traderId: string, context: TradeUpdateContext): void {
    const trader = this.catalog.get(traderId);
    const dock = findDock(context.buildings);
    if (!trader || !dock) return;
    const merchant: MerchantVisitSnapshot = {
      id: this.nextMerchantId++,
      traderId: trader.id,
      name: trader.name,
      dockBuildingId: dock.id,
      arrivalTick: context.tick,
      leaveTick: context.tick + trader.stayTicks,
      goods: pickGoods(trader.goods, trader.stockSize, context.rng),
    };
    this.merchants = [...this.merchants, merchant].sort(
      (left, right) => left.arrivalTick - right.arrivalTick || left.id - right.id,
    );
    context.notifications?.emit({
      kind: "merchant-arrived",
      eventKind: "merchant-arrived",
      severity: "info",
      buildingId: dock.id,
      tileX: dock.deliveryTileX,
      tileY: dock.deliveryTileY,
      tick: context.tick,
      message: trader.name + " arrived",
    });
  }

  private departExpired(tick: number, notifications: NotificationCenter | null): void {
    const remaining: MerchantVisitSnapshot[] = [];
    for (const merchant of this.merchants) {
      if (tick < merchant.leaveTick) {
        remaining.push(merchant);
        continue;
      }
      notifications?.emit({
        kind: "merchant-left",
        eventKind: "merchant-left",
        severity: "info",
        buildingId: merchant.dockBuildingId,
        tileX: null,
        tileY: null,
        tick,
        message: merchant.name + " departed",
      });
    }
    this.merchants = remaining;
  }

  private unlockCrop(crop: CropUnlockSnapshot): void {
    if (this.unlockedCrops.some((entry) => entry.id === crop.id)) return;
    this.unlockedCrops = [...this.unlockedCrops, crop].sort(compareCrops);
  }

  private setResult(
    ok: boolean,
    tick: number,
    message: string,
    notifications: NotificationCenter | null,
  ): void {
    this.lastResult = {
      id: this.nextResultId++,
      ok,
      tick: Math.max(0, Math.trunc(tick)),
      message,
    };
    notifications?.emit({
      kind: ok ? "trade-complete" : "trade-failed",
      eventKind: ok ? "trade-complete" : "trade-failed",
      severity: ok ? "info" : "yellow",
      buildingId: null,
      tileX: null,
      tileY: null,
      tick,
      message,
    });
  }
}

export function createTradeManager(
  catalog: TradeCatalog,
  snapshot?: TradeStateSnapshot,
): TradeManager {
  return new TradeManager(catalog, snapshot ?? EMPTY_TRADE_STATE);
}

export function nextArrivalTick(
  tick: number,
  firstArrivalTick: number,
  intervalTicks: number,
): number {
  const currentTick = Math.max(0, Math.trunc(tick));
  const first = Math.max(0, Math.trunc(firstArrivalTick));
  const interval = Math.max(1, Math.trunc(intervalTicks));
  if (currentTick <= first) return first;
  return first + Math.ceil((currentTick - first + 1) / interval) * interval;
}

function findDock(buildings: readonly BuildingSnapshot[]): BuildingSnapshot | null {
  return (
    buildings
      .filter((building) => building.state === "built" && building.defId === "building.trader_dock")
      .sort((left, right) => left.id - right.id)[0] ?? null
  );
}

function pickGoods(
  goods: readonly TraderGoodDef[],
  stockSize: number,
  rng: Rng,
): TradeOfferSnapshot[] {
  const shuffled = [...goods].sort((left, right) => left.id.localeCompare(right.id));
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = rng.range(0, index);
    const tmp = shuffled[index]!;
    shuffled[index] = shuffled[swapIndex]!;
    shuffled[swapIndex] = tmp;
  }
  return shuffled
    .slice(0, Math.max(1, Math.trunc(stockSize)))
    .map((good) => ({
      goodId: good.id,
      resourceId: good.resource,
      count: good.count,
      availableCount: good.count,
      offerResourceId: good.price.resource,
      offerCount: good.price.count,
      unlockCrop: good.unlockCrop ? { ...good.unlockCrop } : null,
      livestock: good.livestock ?? false,
    }))
    .sort(compareGoods);
}

function normalizeMerchants(merchants: readonly MerchantVisitSnapshot[]): MerchantVisitSnapshot[] {
  return merchants
    .map((merchant) => ({
      ...merchant,
      goods: [...merchant.goods]
        .map((good) => ({ ...good, unlockCrop: good.unlockCrop ? { ...good.unlockCrop } : null }))
        .sort(compareGoods),
    }))
    .sort((left, right) => left.arrivalTick - right.arrivalTick || left.id - right.id);
}

function normalizeCrops(crops: readonly CropUnlockSnapshot[]): CropUnlockSnapshot[] {
  const byId = new Map<string, CropUnlockSnapshot>();
  for (const crop of crops) {
    if (crop.id.length > 0 && crop.name.length > 0)
      byId.set(crop.id, { id: crop.id, name: crop.name });
  }
  return Array.from(byId.values()).sort(compareCrops);
}

function compareGoods(left: TradeOfferSnapshot, right: TradeOfferSnapshot): number {
  return left.goodId.localeCompare(right.goodId);
}

function compareCrops(left: CropUnlockSnapshot, right: CropUnlockSnapshot): number {
  return left.id.localeCompare(right.id);
}

function resourceLabel(resourceId: string): string {
  return resourceId.replace(/^resource\./, "").replace(/_/g, " ");
}
