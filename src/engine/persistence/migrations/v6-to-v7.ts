import { MAX_TOOL_DURABILITY } from "../../../runtime/citizens/tools";
import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

export const migrationV6ToV7: Migration = {
  from: 6,
  to: 7,
  message: "v6 -> v7 citizen tool durability",
  apply: (body) => applyToolDurabilityDefaults(body),
};

export function applyToolDurabilityDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    citizens: body.citizens
      .map((citizen) => ({
        ...citizen,
        toolDurability: clampToolDurability(citizen.toolDurability ?? MAX_TOOL_DURABILITY),
      }))
      .sort((left, right) => left.id - right.id),
    citizenIdentities: body.citizenIdentities
      .map((identity) => ({
        ...identity,
        toolDurability: clampToolDurability(identity.toolDurability ?? MAX_TOOL_DURABILITY),
      }))
      .sort((left, right) => left.citizenId - right.citizenId),
  };
}

function clampToolDurability(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_TOOL_DURABILITY, Math.max(0, Math.trunc(value)));
}
