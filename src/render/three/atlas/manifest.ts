import { buildIconAtlas } from "./builder";

export const ICON_DEFINITIONS = [
  { name: "build", glyph: "B", foreground: "#1c2127", background: "#c9a96e" },
  { name: "rotate", glyph: "R", foreground: "#d6dde4", background: "#596574" },
  { name: "cancel", glyph: "X", foreground: "#d6dde4", background: "#6b3b3b" },
  { name: "save", glyph: "S", foreground: "#d6dde4", background: "#3d5a80" },
  { name: "load", glyph: "L", foreground: "#d6dde4", background: "#2f6f5f" },
  { name: "rename", glyph: "N", foreground: "#d6dde4", background: "#6b5a3b" },
  { name: "delete", glyph: "D", foreground: "#d6dde4", background: "#7f3b3b" },
  { name: "close", glyph: "×", foreground: "#d6dde4", background: "#343b45" },
  { name: "plus", glyph: "+", foreground: "#1c2127", background: "#6dbf78" },
  { name: "minus", glyph: "−", foreground: "#1c2127", background: "#e0b35a" },
  { name: "warning", glyph: "!", foreground: "#1c2127", background: "#e0b35a" },
  { name: "event", glyph: "E", foreground: "#d6dde4", background: "#4f6072" },
  { name: "calendar", glyph: "C", foreground: "#d6dde4", background: "#4b5f8f" },
  { name: "temp", glyph: "T", foreground: "#1c2127", background: "#f0c987" },
  { name: "population", glyph: "P", foreground: "#d6dde4", background: "#6a527f" },
  { name: "graphs", glyph: "G", foreground: "#d6dde4", background: "#476b5a" },
  { name: "trader", glyph: "$", foreground: "#1c2127", background: "#d3b15f" },
  { name: "limits", glyph: "=", foreground: "#d6dde4", background: "#57606d" },
  { name: "home", glyph: "H", foreground: "#d6dde4", background: "#7b6045" },
  { name: "citizen", glyph: "i", foreground: "#1c2127", background: "#7ba7d7" },
  { name: "tile", glyph: "#", foreground: "#d6dde4", background: "#4f6f48" },
  { name: "resource", glyph: "r", foreground: "#d6dde4", background: "#5e7d50" },
  { name: "food", glyph: "f", foreground: "#1c2127", background: "#9bbf6d" },
  { name: "wood", glyph: "w", foreground: "#d6dde4", background: "#7a5735" },
  { name: "stone", glyph: "s", foreground: "#d6dde4", background: "#6c747c" },
  { name: "tools", glyph: "t", foreground: "#1c2127", background: "#b58a4c" },
  { name: "health", glyph: "+", foreground: "#d6dde4", background: "#5e8f68" },
  { name: "happiness", glyph: "☺", foreground: "#1c2127", background: "#e0c35a" },
  { name: "play", glyph: "▶", foreground: "#1c2127", background: "#6dbf78" },
  { name: "pause", glyph: "Ⅱ", foreground: "#1c2127", background: "#e0b35a" },
  { name: "step", glyph: "▷", foreground: "#1c2127", background: "#8db6d8" },
  { name: "audio", glyph: "A", foreground: "#d6dde4", background: "#5d6090" },
  { name: "mute", glyph: "M", foreground: "#d6dde4", background: "#6b3b3b" },
  { name: "music", glyph: "♪", foreground: "#d6dde4", background: "#6f527f" },
  { name: "sfx", glyph: "*", foreground: "#1c2127", background: "#d68a5a" },
  { name: "ambient", glyph: "~", foreground: "#d6dde4", background: "#527f6f" },
  { name: "rain", glyph: "∕", foreground: "#d6dde4", background: "#3d5f86" },
  { name: "snow", glyph: "✦", foreground: "#1c2127", background: "#d6dde4" },
  { name: "dust", glyph: "·", foreground: "#1c2127", background: "#d0ad70" },
] as const;

export type IconName = (typeof ICON_DEFINITIONS)[number]["name"];

export const ICON_NAMES = ICON_DEFINITIONS.map((definition) => definition.name) as readonly IconName[];

export const ICON_ATLAS = buildIconAtlas(ICON_DEFINITIONS, { cellSize: 32, columns: 8 });
export const ICON_ATLAS_MANIFEST = ICON_ATLAS.manifest;
export const ICON_ATLAS_DATA_URI = ICON_ATLAS.dataUri;
export const ICON_ATLAS_BYTE_LIMIT = 512 * 1024;
