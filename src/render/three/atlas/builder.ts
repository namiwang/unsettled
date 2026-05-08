export interface IconDefinition {
  readonly name: string;
  readonly glyph: string;
  readonly foreground: string;
  readonly background: string;
}

export interface IconAtlasEntry {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface BuiltIconAtlas<TName extends string> {
  readonly width: number;
  readonly height: number;
  readonly cellSize: number;
  readonly dataUri: string;
  readonly byteLength: number;
  readonly manifest: Record<TName, IconAtlasEntry>;
}

export function buildIconAtlas<const TDefinition extends readonly IconDefinition[]>(
  definitions: TDefinition,
  options: { readonly cellSize?: number; readonly columns?: number } = {},
): BuiltIconAtlas<TDefinition[number]["name"]> {
  const cellSize = Math.max(16, Math.trunc(options.cellSize ?? 32));
  const columns = Math.max(1, Math.trunc(options.columns ?? 8));
  const rows = Math.max(1, Math.ceil(definitions.length / columns));
  const width = columns * cellSize;
  const height = rows * cellSize;
  const manifestEntries: [TDefinition[number]["name"], IconAtlasEntry][] = [];
  const svgParts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="none"/>`,
  ];

  definitions.forEach((definition, index) => {
    const column = index % columns;
    const row = Math.trunc(index / columns);
    const x = column * cellSize;
    const y = row * cellSize;
    manifestEntries.push([definition.name, { x, y, w: cellSize, h: cellSize }]);
    svgParts.push(
      `<g transform="translate(${x} ${y})">`,
      `<rect x="1" y="1" width="${cellSize - 2}" height="${cellSize - 2}" rx="7" fill="${escapeSvg(definition.background)}"/>`,
      `<circle cx="${cellSize * 0.72}" cy="${cellSize * 0.28}" r="${cellSize * 0.12}" fill="rgba(255,255,255,0.18)"/>`,
      `<text x="${cellSize / 2}" y="${cellSize * 0.66}" text-anchor="middle" font-family="ui-monospace,Menlo,monospace" font-size="${cellSize * 0.48}" font-weight="700" fill="${escapeSvg(definition.foreground)}">${escapeSvg(definition.glyph)}</text>`,
      `</g>`,
    );
  });
  svgParts.push("</svg>");

  const svg = svgParts.join("");
  const dataUri = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return {
    width,
    height,
    cellSize,
    dataUri,
    byteLength: dataUri.length,
    manifest: Object.fromEntries(manifestEntries) as Record<TDefinition[number]["name"], IconAtlasEntry>,
  };
}

function escapeSvg(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
