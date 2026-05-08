import type { Migration } from "../migrations";
import type { SerializedSaveBody } from "../serialize";

export const migrationV7ToV8: Migration = {
  from: 7,
  to: 8,
  message: "v7 -> v8 trade and resource limits",
  apply: (body) => applyTradeAndLimitDefaults(body),
};

export function applyTradeAndLimitDefaults(body: SerializedSaveBody): SerializedSaveBody {
  return {
    ...body,
    professions: body.professions ?? { quotas: [] },
    trade: body.trade ?? {
      scheduler: [],
      merchants: [],
      unlockedCrops: [],
      lastResult: null,
      nextMerchantId: 1,
      nextResultId: 1,
    },
    resourceLimits: body.resourceLimits ?? { limits: [] },
  };
}
