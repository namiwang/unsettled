import type { ContentBundle, TraderDef, TraderGoodDef } from "../../engine/content/schema";

export class TradeCatalog {
  private readonly tradersById = new Map<string, TraderDef>();

  constructor(traders: readonly TraderDef[] = []) {
    for (const trader of [...traders].sort((left, right) => left.id.localeCompare(right.id))) {
      this.tradersById.set(trader.id, trader);
    }
  }

  all(): readonly TraderDef[] {
    return Array.from(this.tradersById.values()).sort((left, right) =>
      left.id.localeCompare(right.id),
    );
  }

  first(): TraderDef | null {
    return this.all()[0] ?? null;
  }

  get(traderId: string): TraderDef | null {
    return this.tradersById.get(traderId) ?? null;
  }

  good(traderId: string, goodId: string): TraderGoodDef | null {
    return this.get(traderId)?.goods.find((good) => good.id === goodId) ?? null;
  }
}

export function createTradeCatalog(contentBundle: ContentBundle): TradeCatalog {
  return new TradeCatalog(contentBundle.traders ?? []);
}
