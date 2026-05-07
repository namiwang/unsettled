import type { Migration } from "../migrations";

export const migrationV1ToV2: Migration = {
  from: 1,
  to: 2,
  message: "v1 -> v2 no-op save schema exercise",
  apply: (body) => body,
};
