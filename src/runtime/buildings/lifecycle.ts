export const BUILDING_STATES = [
  "blueprint",
  "under-construction-25",
  "under-construction-50",
  "under-construction-75",
  "built",
] as const;

export type BuildingState = (typeof BUILDING_STATES)[number];

export function constructionStateForProgress(progress: number): BuildingState {
  const clamped = Math.min(100, Math.max(0, Math.trunc(progress)));
  if (clamped >= 100) return "built";
  if (clamped >= 75) return "under-construction-75";
  if (clamped >= 50) return "under-construction-50";
  if (clamped >= 25) return "under-construction-25";
  return "blueprint";
}

export function constructionBucketIndex(progress: number): 0 | 1 | 2 | 3 | 4 {
  const state = constructionStateForProgress(progress);
  switch (state) {
    case "built":
      return 4;
    case "under-construction-75":
      return 3;
    case "under-construction-50":
      return 2;
    case "under-construction-25":
      return 1;
    case "blueprint":
      return 0;
  }
}
