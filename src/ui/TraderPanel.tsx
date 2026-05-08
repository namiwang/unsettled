import { useEffect, useMemo, useRef, useState } from "react";

import type { ResourceDef } from "../engine/content/schema";
import { t } from "../i18n";
import type { SimRuntime } from "../runtime/sim";
import { Icon } from "./shell/Icon";

interface TraderPanelProps {
  readonly runtime: SimRuntime | null;
  readonly resources: readonly ResourceDef[];
}

const REFRESH_MS = 250;

export function TraderPanel({ runtime, resources }: TraderPanelProps) {
  const [open, setOpen] = useState(false);
  const [trade, setTrade] = useState(() => runtime?.sim.getTradeState() ?? null);
  const [localMessage, setLocalMessage] = useState<string | null>(null);
  const lastMerchantId = useRef<number | null>(null);
  const resourceNames = useMemo(() => resourceNameMap(resources), [resources]);

  useEffect(() => {
    setTrade(runtime?.sim.getTradeState() ?? null);
    if (!runtime) return undefined;
    const interval = window.setInterval(() => setTrade(runtime.sim.getTradeState()), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime]);

  const merchant = trade?.merchants[0] ?? null;
  useEffect(() => {
    if (!merchant || merchant.id === lastMerchantId.current) return;
    lastMerchantId.current = merchant.id;
    setOpen(true);
  }, [merchant]);

  const tradableCounts = countTradableResources(runtime);
  const activeCount = trade?.merchants.length ?? 0;
  const statusText = merchant ? merchant.name : "No merchant";
  const lastResult = trade?.lastResult ?? null;
  const message = localMessage ?? lastResult?.message ?? null;

  return (
    <section className="trader-panel" aria-label="trade panel">
      <button
        type="button"
        className="trader-panel__trigger"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
      >
        <Icon name="trader" />Trade{activeCount > 0 ? " " + activeCount : ""}
      </button>
      {open && (
        <div className="trader-panel__body">
          <header className="trader-panel__head">
            <h2>{statusText}</h2>
            {merchant && <span>{formatTicks(merchant.leaveTick - (runtime?.getTick() ?? 0))}</span>}
          </header>
          {!merchant && <p className="trader-panel__empty">{t("trader.empty")}</p>}
          {merchant && (
            <div className="trader-panel__grid">
              {merchant.goods.map((good) => {
                const available = tradableCounts.get(good.offerResourceId) ?? 0;
                const disabled = good.availableCount <= 0 || available < good.offerCount;
                return (
                  <div className="trader-panel__offer" key={good.goodId}>
                    <div>
                      <strong>
                        {good.count} {resourceName(good.resourceId, resourceNames)}
                      </strong>
                      <span>
                        {good.unlockCrop
                          ? good.unlockCrop.name
                          : good.livestock
                            ? "Livestock"
                            : "Cargo"}
                      </span>
                    </div>
                    <div>
                      <span>
                        {good.offerCount} {resourceName(good.offerResourceId, resourceNames)}
                      </span>
                      <span>{available} {t("trader.onHand")}</span>
                    </div>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        if (!runtime || !merchant) return;
                        if (available < good.offerCount) {
                          setLocalMessage(
                            "Not enough " + resourceName(good.offerResourceId, resourceNames),
                          );
                          return;
                        }
                        setLocalMessage(null);
                        runtime.sim.commandTrade({ merchantId: merchant.id, goodId: good.goodId });
                        window.setTimeout(() => setTrade(runtime.sim.getTradeState()), 50);
                      }}
                    >
                      Barter
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {message && (
            <p
              className={
                lastResult?.ok
                  ? "trader-panel__message trader-panel__message--ok"
                  : "trader-panel__message"
              }
            >
              {message}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function resourceNameMap(resources: readonly ResourceDef[]): ReadonlyMap<string, string> {
  return new Map(resources.map((resource) => [resource.id, resource.name]));
}

function resourceName(resourceId: string, names: ReadonlyMap<string, string>): string {
  return names.get(resourceId) ?? resourceId.replace(/^resource\./, "").replace(/_/g, " ");
}

function countTradableResources(runtime: SimRuntime | null): Map<string, number> {
  const counts = new Map<string, number>();
  if (!runtime) return counts;
  for (const zone of runtime.sim.getStockpiles()) {
    for (const slot of zone.slots) {
      if (!slot?.resourceId || slot.count <= 0) continue;
      counts.set(slot.resourceId, (counts.get(slot.resourceId) ?? 0) + slot.count);
    }
  }
  for (const building of runtime.sim.getBuildings()) {
    for (const line of building.internalInventory) {
      if (line.count <= 0) continue;
      counts.set(line.resourceId, (counts.get(line.resourceId) ?? 0) + line.count);
    }
  }
  return counts;
}

function formatTicks(ticks: number): string {
  const days = Math.max(0, Math.ceil(ticks / 240));
  return days + "d";
}
