import { useCallback, useEffect, useMemo, useState } from "react";

import type { BuildingSnapshot, SimRuntime } from "../../runtime/sim";
import { Icon } from "../shell/Icon";

interface BuildingInspectorProps {
  readonly runtime: SimRuntime | null;
  readonly buildingId: number | null;
  readonly onClose: () => void;
}

const REFRESH_MS = 250;

export function BuildingInspector({ runtime, buildingId, onClose }: BuildingInspectorProps) {
  const [building, setBuilding] = useState<BuildingSnapshot | null>(() =>
    readBuilding(runtime, buildingId),
  );
  const [confirming, setConfirming] = useState(false);
  const [selectedCrop, setSelectedCrop] = useState("crop.grain");

  useEffect(() => {
    setBuilding(readBuilding(runtime, buildingId));
    if (!runtime || buildingId === null) return undefined;
    const interval = window.setInterval(
      () => setBuilding(readBuilding(runtime, buildingId)),
      REFRESH_MS,
    );
    return () => window.clearInterval(interval);
  }, [buildingId, runtime]);

  useEffect(() => {
    if (!confirming) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirming(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirming]);

  const costText = useMemo(() => {
    if (!building || building.buildCost.length === 0) return "none";
    return building.buildCost
      .map(
        (line) =>
          line.resourceId.replace("resource.", "") + " " + line.delivered + "/" + line.required,
      )
      .join(" · ");
  }, [building]);

  const demolish = useCallback(() => {
    if (!runtime || !building) return;
    runtime.sim.commandDemolishBuilding(building.id);
    setConfirming(false);
    onClose();
  }, [building, onClose, runtime]);

  const setWorkers = useCallback(
    (count: number) => {
      if (!runtime || !building) return;
      runtime.sim.commandSetBuildingWorkers(building.id, count);
      setBuilding(readBuilding(runtime, building.id));
    },
    [building, runtime],
  );

  if (buildingId === null || !building) return null;
  const needsConfirmation = building.state !== "built";
  const household =
    building.householdId === null
      ? null
      : (runtime?.sim.getHousehold(building.householdId) ?? null);
  const householdMembers = household
    ? household.memberIds
        .map((memberId) => runtime?.sim.getCitizen(memberId))
        .filter(
          (citizen): citizen is NonNullable<ReturnType<SimRuntime["sim"]["getCitizen"]>> =>
            citizen !== null && citizen !== undefined,
        )
    : [];
  const cropOptions =
    building.defId === "building.crop_field" ? (runtime?.sim.getCropOptions() ?? []) : [];

  return (
    <aside className="building-inspector" aria-label="building inspector">
      <header className="building-inspector__head">
        <h2>{building.name}</h2>
        <button type="button" aria-label="Close inspector" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <dl className="building-inspector__body">
        <dt>State</dt>
        <dd>{building.state}</dd>
        <dt>Progress</dt>
        <dd>{building.progress}%</dd>
        <dt>Materials</dt>
        <dd>{costText}</dd>
        <dt>Labor</dt>
        <dd>
          {building.laborDone}/{building.laborRequired}
        </dd>
        <dt>Capacity</dt>
        <dd>
          {building.occupants}/{building.capacity}
          {building.overcrowded ? " · overcrowded" : ""}
        </dd>
        {household && (
          <>
            <dt>Household</dt>
            <dd>#{household.id}</dd>
            <dt>Members</dt>
            <dd>{householdMembersText(householdMembers)}</dd>
            {/* eslint-disable-next-line no-restricted-syntax -- technical inspector field label */}
            <dt>House stash</dt>
            <dd>{householdInventoryText(household)}</dd>
            <dt>Happiness</dt>
            <dd title={griefTitle(household)}>
              {household.happiness}/10
              {griefPenalty(household) > 0 ? " · -" + griefPenalty(household) + " grief" : ""}
            </dd>
          </>
        )}
        {building.workerCapacity > 0 && (
          <>
            <dt>Workers</dt>
            <dd className="building-inspector__workers">
              <button
                type="button"
                aria-label="Remove worker"
                disabled={building.assignedWorkers <= 0}
                onClick={() => setWorkers(building.assignedWorkers - 1)}
              >
                <Icon name="minus" />
              </button>
              <span>
                {building.assignedWorkers}/{building.workerCapacity}
              </span>
              <button
                type="button"
                aria-label="Add worker"
                disabled={building.assignedWorkers >= building.workerCapacity}
                onClick={() => setWorkers(building.assignedWorkers + 1)}
              >
                <Icon name="plus" />
              </button>
            </dd>
          </>
        )}
        {building.internalCapacity > 0 && (
          <>
            <dt>Storage</dt>
            <dd>{inventoryText(building)}</dd>
          </>
        )}
        {building.recipe && (
          <>
            <dt>Recipe</dt>
            <dd>{recipeText(building)}</dd>
            <dt>Inputs</dt>
            <dd>{recipeInventoryText(building.recipe.inputs, building)}</dd>
            <dt>Outputs</dt>
            <dd>{recipeInventoryText(building.recipe.outputs, building)}</dd>
          </>
        )}
        {building.defId === "building.market" && (
          <>
            <dt>Stock</dt>
            <dd>{stockBreakdownText(building)}</dd>
          </>
        )}
        {building.fuelCapacity > 0 && (
          <>
            <dt>Fuel</dt>
            <dd>
              {building.fuelOnHand}/{building.fuelCapacity}
            </dd>
          </>
        )}
        {building.productionProgress > 0 && (
          <>
            <dt>Work</dt>
            <dd>{building.productionProgress}%</dd>
          </>
        )}
        {building.cropPhase && (
          <>
            <dt>Crop</dt>
            <dd>{building.cropPhase}</dd>
          </>
        )}
        {cropOptions.length > 0 && (
          <>
            <dt>Variety</dt>
            <dd>
              <select
                className="building-inspector__select"
                value={selectedCrop}
                onChange={(event) => setSelectedCrop(event.target.value)}
              >
                {cropOptions.map((crop) => (
                  <option value={crop.id} key={crop.id}>
                    {crop.name}
                  </option>
                ))}
              </select>
            </dd>
          </>
        )}
        {building.radius > 0 && (
          <>
            <dt>Radius</dt>
            <dd>{building.radius}</dd>
          </>
        )}
        {building.status && (
          <>
            <dt>Status</dt>
            <dd>{building.status}</dd>
          </>
        )}
      </dl>
      <button
        type="button"
        className="building-inspector__demolish"
        onClick={() => (needsConfirmation ? setConfirming(true) : demolish())}
      >
        <Icon name="delete" />Demolish
      </button>
      {confirming && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={() => setConfirming(false)}
        >
          <div
            className="demolish-modal"
            role="dialog"
            aria-modal="true"
            aria-label={"Demolish " + building.name}
            onMouseDown={(event) => event.stopPropagation()}
          >
            <p>Demolish {building.name}?</p>
            <div className="demolish-modal__actions">
              <button type="button" onClick={() => setConfirming(false)} autoFocus>
                Cancel
              </button>
              <button type="button" onClick={demolish} className="building-inspector__demolish">
                <Icon name="delete" />Demolish
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}

function readBuilding(
  runtime: SimRuntime | null,
  buildingId: number | null,
): BuildingSnapshot | null {
  if (!runtime || buildingId === null) return null;
  return runtime.sim.getBuilding(buildingId);
}

type HouseholdDetails = NonNullable<ReturnType<SimRuntime["sim"]["getHousehold"]>>;
type CitizenDetails = NonNullable<ReturnType<SimRuntime["sim"]["getCitizen"]>>;

function householdMembersText(members: readonly CitizenDetails[]): string {
  if (members.length === 0) return "none";
  return members.map((member) => member.name + (member.pregnant ? " (expecting)" : "")).join(" · ");
}

function householdInventoryText(household: HouseholdDetails): string {
  if (household.inventory.length === 0) return "empty";
  return household.inventory
    .map((line) => line.resourceId.replace("resource.", "") + " " + line.count)
    .join(" · ");
}

function griefPenalty(household: HouseholdDetails): number {
  return household.grief.reduce((sum, grief) => sum + grief.remaining, 0);
}

function griefTitle(household: HouseholdDetails): string {
  const penalty = griefPenalty(household);
  return (
    "Base 10" + (penalty > 0 ? ", -" + penalty + " grief" : "") + ", total " + household.happiness
  );
}

function inventoryText(building: BuildingSnapshot): string {
  if (building.internalInventory.length === 0) return "empty";
  return building.internalInventory
    .map((line) => line.resourceId.replace("resource.", "") + " " + line.count)
    .join(" · ");
}

function recipeText(building: BuildingSnapshot): string {
  if (!building.recipe) return "none";
  const inputs = building.recipe.inputs.map(formatRecipeLine).join(" + ") || "none";
  const outputs = building.recipe.outputs.map(formatRecipeLine).join(" + ") || "none";
  return inputs + " -> " + outputs + " · " + building.recipe.workTicks + " ticks";
}

function recipeInventoryText(
  lines: NonNullable<BuildingSnapshot["recipe"]>["inputs"],
  building: BuildingSnapshot,
): string {
  if (lines.length === 0) return "none";
  return lines
    .map((line) => {
      const held =
        building.internalInventory.find((entry) => entry.resourceId === line.resourceId)?.count ??
        0;
      return line.resourceId.replace("resource.", "") + " " + held + "/" + line.count;
    })
    .join(" · ");
}

function stockBreakdownText(building: BuildingSnapshot): string {
  if (building.stockBreakdown.length === 0) return "empty";
  return building.stockBreakdown.map((line) => line.category + " " + line.count).join(" · ");
}

function formatRecipeLine(line: NonNullable<BuildingSnapshot["recipe"]>["inputs"][number]): string {
  return line.count + " " + line.resourceId.replace("resource.", "");
}
