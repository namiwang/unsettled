export const MAX_PATHS_PER_TICK = 16;
export const PATH_CACHE_MAX_ENTRIES = 256;

export function maxNodesForMap(width: number, height: number): number {
  return 4 * (width + height);
}
