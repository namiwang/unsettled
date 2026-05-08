import { useEffect, useState } from "react";

import type { PickedTile } from "../../render/picking";
import type { SimRuntime } from "../../runtime/sim";
import { Icon } from "../shell/Icon";

interface TileInspectorProps {
  readonly runtime: SimRuntime | null;
  readonly tile: PickedTile | null;
  readonly onClose: () => void;
}

interface TileDetails {
  readonly node: ReturnType<SimRuntime["sim"]["getResourceNodeAtTile"]>;
  readonly looseItems: ReturnType<SimRuntime["sim"]["getLooseItemsAtTile"]>;
  readonly stockpile: ReturnType<SimRuntime["sim"]["getStockpileAtTile"]>;
  readonly building: ReturnType<SimRuntime["sim"]["getBuildingAtTile"]>;
}

const REFRESH_MS = 250;

export function TileInspector({ runtime, tile, onClose }: TileInspectorProps) {
  const [details, setDetails] = useState<TileDetails>(() => readTileDetails(runtime, tile));

  useEffect(() => {
    setDetails(readTileDetails(runtime, tile));
    if (!runtime || !tile) return undefined;
    const interval = window.setInterval(() => setDetails(readTileDetails(runtime, tile)), REFRESH_MS);
    return () => window.clearInterval(interval);
  }, [runtime, tile]);

  if (!runtime || !tile) return null;

  return (
    <aside className="building-inspector tile-inspector" aria-label="tile inspector">
      <header className="building-inspector__head">
        <h2>Tile {tile.x}, {tile.y}</h2>
        <button type="button" aria-label="Close tile inspector" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>Terrain</dt>
        <dd>{tile.terrainName}</dd>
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
  if (!runtime || !tile) return { node: null, looseItems: [], stockpile: null, building: null };
  return {
    node: runtime.sim.getResourceNodeAtTile(tile.x, tile.y),
    looseItems: runtime.sim.getLooseItemsAtTile(tile.x, tile.y),
    stockpile: runtime.sim.getStockpileAtTile(tile.x, tile.y),
    building: runtime.sim.getBuildingAtTile(tile.x, tile.y),
  };
}

function looseText(items: TileDetails["looseItems"]): string {
  if (items.length === 0) return "none";
  return items.map((item) => item.resourceId.replace("resource.", "") + " " + item.count).join(" · ");
}
