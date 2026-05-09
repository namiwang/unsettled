import { useEffect, useState } from "react";

import type { PickedTile } from "../../render/picking";
import { TICKS_PER_DAY } from "../../runtime/calendar";
import { weatherEventsStatusText } from "../../runtime/calendar/weather-events";
import type { SimRuntime } from "../../runtime/sim";
import {
  type FishStockSnapshot,
  type TreeRegrowthStatus,
  treeRegrowthStatus,
} from "../../runtime/world";
import { Icon } from "../shell/Icon";

interface TileInspectorProps {
  readonly runtime: SimRuntime | null;
  readonly tile: PickedTile | null;
  readonly onClose: () => void;
}

interface TileDetails {
  readonly node: ReturnType<SimRuntime["sim"]["getResourceNodeAtTile"]>;
  readonly fire: ReturnType<SimRuntime["sim"]["getFireAtTile"]>;
  readonly looseItems: ReturnType<SimRuntime["sim"]["getLooseItemsAtTile"]>;
  readonly stockpile: ReturnType<SimRuntime["sim"]["getStockpileAtTile"]>;
  readonly building: ReturnType<SimRuntime["sim"]["getBuildingAtTile"]>;
  readonly biome: {
    readonly climate: string;
    readonly fertility: number;
    readonly fauna: number;
  } | null;
  readonly fishStock: FishStockSnapshot | null;
  readonly regrowth: TreeRegrowthStatus | null;
  readonly weatherStatus: string | null;
  readonly tick: number;
}

const REFRESH_MS = 250;

export function TileInspector({ runtime, tile, onClose }: TileInspectorProps) {
  const [details, setDetails] = useState<TileDetails>(() => readTileDetails(runtime, tile));

  useEffect(() => {
    setDetails(readTileDetails(runtime, tile));
    if (!runtime || !tile) return undefined;
    const interval = window.setInterval(
      () => setDetails(readTileDetails(runtime, tile)),
      REFRESH_MS,
    );
    return () => window.clearInterval(interval);
  }, [runtime, tile]);

  if (!runtime || !tile) return null;

  return (
    <aside className="building-inspector tile-inspector" aria-label="tile inspector">
      <header className="building-inspector__head">
        <h2>
          Tile {tile.x}, {tile.y}
        </h2>
        <button type="button" aria-label="Close tile inspector" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>Terrain</dt>
        <dd>{tile.terrainName}</dd>
        <dt>Climate</dt>
        <dd>{details.biome?.climate ?? "unknown"}</dd>
        <dt>Fertility</dt>
        <dd>{details.biome?.fertility ?? "unknown"}</dd>
        <dt>Fauna</dt>
        <dd>{details.biome?.fauna ?? "unknown"}</dd>
        <dt>Fish</dt>
        <dd>{fishStockText(details.fishStock)}</dd>
        <dt>Regrowth</dt>
        <dd>{regrowthText(details.regrowth, details.node, details.tick)}</dd>
        <dt>Weather</dt>
        <dd>{details.weatherStatus ?? "none"}</dd>
        <dt>Fire</dt>
        <dd>{details.fire ? "intensity " + details.fire.intensity + "/10" : "none"}</dd>
        <dt>Building</dt>
        <dd>{details.building ? details.building.name + " #" + details.building.id : "none"}</dd>
        <dt>Resource</dt>
        <dd>{details.node ? details.node.kind + " #" + details.node.id : "none"}</dd>
        <dt>Stockpile</dt>
        <dd>{details.stockpile ? "#" + details.stockpile.id : "none"}</dd>
        <dt>Loose</dt>
        <dd>{looseText(details.looseItems)}</dd>
      </dl>
    </aside>
  );
}

function readTileDetails(runtime: SimRuntime | null, tile: PickedTile | null): TileDetails {
  if (!runtime || !tile) {
    return {
      node: null,
      fire: null,
      looseItems: [],
      stockpile: null,
      building: null,
      biome: null,
      fishStock: null,
      regrowth: null,
      weatherStatus: null,
      tick: 0,
    };
  }
  const world = runtime.sim.getWorld();
  const biome = world.biome;
  const node = runtime.sim.getResourceNodeAtTile(tile.x, tile.y);
  const fire = runtime.sim.getFireAtTile(tile.x, tile.y);
  const stockpile = runtime.sim.getStockpileAtTile(tile.x, tile.y);
  const building = runtime.sim.getBuildingAtTile(tile.x, tile.y);
  const tick = runtime.getTick();
  return {
    node,
    fire,
    looseItems: runtime.sim.getLooseItemsAtTile(tile.x, tile.y),
    stockpile,
    building,
    biome: biome.inBounds(tile.x, tile.y)
      ? {
          climate: biome.getClimateBand(tile.x, tile.y),
          fertility: biome.getFertility(tile.x, tile.y),
          fauna: biome.getFauna(tile.x, tile.y),
        }
      : null,
    fishStock: world.fishStocks.getAtTile(tile.x, tile.y),
    regrowth: treeRegrowthStatus({
      terrain: world.terrain,
      biome,
      tileX: tile.x,
      tileY: tile.y,
      tick,
      isOccupied: () => Boolean(node || stockpile || building),
    }),
    weatherStatus: weatherEventsStatusText(runtime.sim.getActiveWeatherEvents(), tick),
    tick,
  };
}

function looseText(items: TileDetails["looseItems"]): string {
  if (items.length === 0) return "none";
  return items
    .map((item) => item.resourceId.replace("resource.", "") + " " + item.count)
    .join(" · ");
}

function fishStockText(stock: FishStockSnapshot | null): string {
  if (!stock) return "none";
  return stock.stock + "/" + stock.maxStock + " #" + stock.id;
}

function regrowthText(
  status: TreeRegrowthStatus | null,
  node: TileDetails["node"],
  tick: number,
): string {
  if (node?.kind === "tree") return "tree present";
  if (node?.kind === "sapling" && node.matureTick !== null) {
    return "sapling " + daysUntil(node.matureTick, tick) + "d";
  }
  if (!status) return "n/a";
  if (status.eligible) return "window " + status.daysUntilWindow + "d";
  if (status.reason === "occupied") return "blocked: occupied";
  if (status.reason === "season") return "blocked: season";
  if (status.reason === "low-fertility") return "blocked: fertility";
  if (status.reason === "no-adjacent-forest") return "blocked: forest";
  return "blocked";
}

function daysUntil(targetTick: number, currentTick: number): number {
  return Math.max(0, Math.ceil((targetTick - currentTick) / TICKS_PER_DAY));
}
