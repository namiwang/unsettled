import type { CostGrid } from "../world";

export function findAdjacentWorkTile(
  costGrid: CostGrid,
  target: { readonly x: number; readonly y: number },
  origin: { readonly x: number; readonly y: number },
): { x: number; y: number } | null {
  const candidates: { x: number; y: number; distance: number; index: number }[] = [];
  let candidateIndex = 0;
  for (let offsetY = -1; offsetY <= 1; offsetY++) {
    for (let offsetX = -1; offsetX <= 1; offsetX++) {
      if (offsetX === 0 && offsetY === 0) continue;
      const tileX = target.x + offsetX;
      const tileY = target.y + offsetY;
      if (!costGrid.isWalkable(tileX, tileY)) {
        candidateIndex += 1;
        continue;
      }
      candidates.push({
        x: tileX,
        y: tileY,
        distance: Math.abs(tileX - origin.x) + Math.abs(tileY - origin.y),
        index: candidateIndex,
      });
      candidateIndex += 1;
    }
  }
  candidates.sort(
    (leftCandidate, rightCandidate) =>
      leftCandidate.distance - rightCandidate.distance ||
      leftCandidate.y - rightCandidate.y ||
      leftCandidate.x - rightCandidate.x ||
      leftCandidate.index - rightCandidate.index,
  );
  const chosen = candidates[0];
  return chosen ? { x: chosen.x, y: chosen.y } : null;
}
