import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

export const migrationV3ToV4: Migration = {
  from: 3,
  to: 4,
  message: "v3 -> v4 survival state defaults",
  apply: (body) => applySurvivalDefaults(body),
};

export function applySurvivalDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    resourceNodes: body.resourceNodes.map((node) => ({
      ...node,
      createdTick: node.createdTick ?? 0,
      matureTick: node.matureTick ?? null,
    })),
    citizenIdentities: body.citizenIdentities.map((identity) => ({
      ...identity,
      lifeStage: identity.lifeStage ?? "adult",
    })),
    notifications: body.notifications ?? [],
    notificationSnoozes: body.notificationSnoozes ?? [],
  };
}
