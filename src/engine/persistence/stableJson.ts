export function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

export function sortValue(value: unknown): unknown {
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(sortValue);
  if (!value || typeof value !== "object") {
    if (typeof value === "bigint") return value.toString();
    return value;
  }
  const input = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(input).sort()) {
    const child = input[key];
    if (child !== undefined) sorted[key] = sortValue(child);
  }
  return sorted;
}
