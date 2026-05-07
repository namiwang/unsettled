export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
}

export function isOverlayChordPrefix(key: string): boolean {
  return key === "~" || key === "`";
}

export function digitFromOverlayKey(key: string): number | null {
  if (/^[0-3]$/.test(key)) return Number(key);
  if (/^Digit[0-3]$/.test(key)) return Number(key.slice("Digit".length));
  return null;
}
