import type { BuildingDef } from "../engine/content/schema";
import {
  cancelPlacement,
  openBuildMenu,
  type PlacementState,
  rotatePlacement,
  startPlacement,
} from "./placement";
import { Icon } from "./shell/Icon";

interface BuildMenuProps {
  readonly definitions: readonly BuildingDef[];
  readonly placement: PlacementState;
  readonly onPlacementChange: (placement: PlacementState) => void;
}

export function BuildMenu({ definitions, placement, onPlacementChange }: BuildMenuProps) {
  const isOpen = placement.mode === "selecting" || placement.mode === "placing";
  const selected = definitions.find((definition) => definition.id === placement.defId) ?? null;
  return (
    <section className="build-menu" aria-label="build menu">
      <button
        type="button"
        className="build-menu__trigger"
        onClick={() => onPlacementChange(isOpen ? cancelPlacement(placement) : openBuildMenu(placement))}
        aria-expanded={isOpen}
      >
        <Icon name="build" />Build
      </button>
      {isOpen && (
        <div className="build-menu__popover">
          <div className="build-menu__items">
            {definitions.map((definition) => (
              <button
                type="button"
                key={definition.id}
                onClick={() => onPlacementChange(startPlacement(definition))}
                className={definition.id === placement.defId ? "is-active" : undefined}
              >
                {definition.name}
              </button>
            ))}
          </div>
          {placement.mode === "placing" && selected && (
            <div className="build-menu__placing">
              <span>{selected.name}</span>
              <button type="button" onClick={() => onPlacementChange(rotatePlacement(placement))}>
                <Icon name="rotate" />Rotate
              </button>
              <button type="button" onClick={() => onPlacementChange(cancelPlacement(placement))}>
                <Icon name="cancel" />Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
