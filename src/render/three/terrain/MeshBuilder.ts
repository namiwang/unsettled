import { BufferAttribute, BufferGeometry } from "three";

import type { ChunkCoord } from "../../../runtime/world";
import { buildTerrainHeightMap, heightAtCorner, type TerrainHeightMap } from "./heightmap";
import { type SeasonIndex, writeTerrainColor } from "./season";

export interface TerrainMeshBuildInput {
  readonly width: number;
  readonly height: number;
  readonly terrain: Uint8Array;
  readonly season?: SeasonIndex;
  readonly heightMap?: TerrainHeightMap;
}

export interface TerrainChunkMeshBuildInput extends TerrainMeshBuildInput {
  readonly chunk: ChunkCoord;
}

export interface TerrainMeshGeometry {
  readonly geometry: BufferGeometry;
  readonly heightMap: TerrainHeightMap;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly bufferBytes: number;
}

const COMPONENTS_PER_VERTEX = 3;
const VERTICES_PER_TILE = 4;
const INDICES_PER_TILE = 6;

export function buildTerrainMeshGeometry(input: TerrainMeshBuildInput): TerrainMeshGeometry {
  validateMeshInput(input);
  const { width, height, terrain } = input;
  const season = input.season ?? 0;
  const heightMap = input.heightMap ?? buildTerrainHeightMap(input);
  if (heightMap.width !== width || heightMap.height !== height) {
    throw new RangeError("heightmap dimensions do not match terrain dimensions");
  }

  const tileCount = width * height;
  const vertexCount = tileCount * VERTICES_PER_TILE;
  const indexCount = tileCount * INDICES_PER_TILE;
  const positions = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const normals = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const colors = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const indices = vertexCount > 0xffff ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  for (let tileY = 0; tileY < height; tileY += 1) {
    for (let tileX = 0; tileX < width; tileX += 1) {
      const tileIndex = tileY * width + tileX;
      const vertexOffset = tileIndex * VERTICES_PER_TILE;
      const positionOffset = vertexOffset * COMPONENTS_PER_VERTEX;
      writeTilePositions(positions, positionOffset, heightMap, tileX, tileY);
      writeTileNormals(normals, positionOffset);
      writeTileColors(colors, positionOffset, terrain[tileIndex] ?? 0, season);
      writeTileIndices(indices, tileIndex * INDICES_PER_TILE, vertexOffset);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, COMPONENTS_PER_VERTEX));
  geometry.setAttribute("normal", new BufferAttribute(normals, COMPONENTS_PER_VERTEX));
  geometry.setAttribute("color", new BufferAttribute(colors, COMPONENTS_PER_VERTEX));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    geometry,
    heightMap,
    vertexCount,
    indexCount,
    bufferBytes: terrainMeshBufferBytes(geometry),
  };
}

export function buildTerrainChunkMeshGeometry(
  input: TerrainChunkMeshBuildInput,
): TerrainMeshGeometry {
  validateMeshInput(input);
  const { width, height, terrain, chunk } = input;
  if (chunk.minX < 0 || chunk.minY < 0 || chunk.maxX > width || chunk.maxY > height) {
    throw new RangeError("terrain chunk bounds do not fit terrain dimensions");
  }
  const season = input.season ?? 0;
  const heightMap = input.heightMap ?? buildTerrainHeightMap(input);
  if (heightMap.width !== width || heightMap.height !== height) {
    throw new RangeError("heightmap dimensions do not match terrain dimensions");
  }
  const chunkWidth = Math.max(0, chunk.maxX - chunk.minX);
  const chunkHeight = Math.max(0, chunk.maxY - chunk.minY);
  const tileCount = chunkWidth * chunkHeight;
  const vertexCount = tileCount * VERTICES_PER_TILE;
  const indexCount = tileCount * INDICES_PER_TILE;
  const positions = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const normals = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const colors = new Float32Array(vertexCount * COMPONENTS_PER_VERTEX);
  const indices = vertexCount > 0xffff ? new Uint32Array(indexCount) : new Uint16Array(indexCount);

  let localTileIndex = 0;
  for (let tileY = chunk.minY; tileY < chunk.maxY; tileY += 1) {
    for (let tileX = chunk.minX; tileX < chunk.maxX; tileX += 1) {
      const vertexOffset = localTileIndex * VERTICES_PER_TILE;
      const positionOffset = vertexOffset * COMPONENTS_PER_VERTEX;
      writeTilePositions(positions, positionOffset, heightMap, tileX, tileY);
      writeTileNormals(normals, positionOffset);
      writeTileColors(colors, positionOffset, terrain[tileY * width + tileX] ?? 0, season);
      writeTileIndices(indices, localTileIndex * INDICES_PER_TILE, vertexOffset);
      localTileIndex += 1;
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, COMPONENTS_PER_VERTEX));
  geometry.setAttribute("normal", new BufferAttribute(normals, COMPONENTS_PER_VERTEX));
  geometry.setAttribute("color", new BufferAttribute(colors, COMPONENTS_PER_VERTEX));
  geometry.setIndex(new BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  return {
    geometry,
    heightMap,
    vertexCount,
    indexCount,
    bufferBytes: terrainMeshBufferBytes(geometry),
  };
}

export function updateTerrainMeshColors(
  geometry: BufferGeometry,
  input: Omit<TerrainMeshBuildInput, "heightMap">,
): void {
  validateMeshInput(input);
  const color = geometry.getAttribute("color");
  if (!(color instanceof BufferAttribute) || !(color.array instanceof Float32Array)) {
    throw new Error("terrain geometry is missing a Float32 color attribute");
  }
  const expectedValues = input.terrain.length * VERTICES_PER_TILE * COMPONENTS_PER_VERTEX;
  if (color.array.length !== expectedValues) {
    throw new RangeError(
      `terrain color attribute has ${color.array.length} values; expected ${expectedValues}`,
    );
  }
  const season = input.season ?? 0;
  for (let tileIndex = 0; tileIndex < input.terrain.length; tileIndex += 1) {
    const offset = tileIndex * VERTICES_PER_TILE * COMPONENTS_PER_VERTEX;
    writeTileColors(color.array, offset, input.terrain[tileIndex] ?? 0, season);
  }
  color.needsUpdate = true;
}

export function updateTerrainChunkMeshColors(
  geometry: BufferGeometry,
  input: Omit<TerrainChunkMeshBuildInput, "heightMap">,
): void {
  validateMeshInput(input);
  const color = geometry.getAttribute("color");
  if (!(color instanceof BufferAttribute) || !(color.array instanceof Float32Array)) {
    throw new Error("terrain chunk geometry is missing a Float32 color attribute");
  }
  const chunkWidth = input.chunk.maxX - input.chunk.minX;
  const chunkHeight = input.chunk.maxY - input.chunk.minY;
  const expectedValues = chunkWidth * chunkHeight * VERTICES_PER_TILE * COMPONENTS_PER_VERTEX;
  if (color.array.length !== expectedValues) {
    throw new RangeError(
      `terrain chunk color attribute has ${color.array.length} values; expected ${expectedValues}`,
    );
  }
  const season = input.season ?? 0;
  let localTileIndex = 0;
  for (let tileY = input.chunk.minY; tileY < input.chunk.maxY; tileY += 1) {
    for (let tileX = input.chunk.minX; tileX < input.chunk.maxX; tileX += 1) {
      const offset = localTileIndex * VERTICES_PER_TILE * COMPONENTS_PER_VERTEX;
      writeTileColors(color.array, offset, input.terrain[tileY * input.width + tileX] ?? 0, season);
      localTileIndex += 1;
    }
  }
  color.needsUpdate = true;
}

export function terrainMeshBufferBytes(geometry: BufferGeometry): number {
  let bytes = 0;
  for (const attributeName of Object.keys(geometry.attributes).sort()) {
    bytes += geometry.getAttribute(attributeName).array.byteLength;
  }
  bytes += geometry.getIndex()?.array.byteLength ?? 0;
  return bytes;
}

function writeTilePositions(
  positions: Float32Array,
  offset: number,
  heightMap: TerrainHeightMap,
  tileX: number,
  tileY: number,
): void {
  const west = tileX;
  const east = tileX + 1;
  const north = tileY;
  const south = tileY + 1;
  writeVertex(positions, offset, west, heightAtCorner(heightMap, west, north), north);
  writeVertex(positions, offset + 3, east, heightAtCorner(heightMap, east, north), north);
  writeVertex(positions, offset + 6, west, heightAtCorner(heightMap, west, south), south);
  writeVertex(positions, offset + 9, east, heightAtCorner(heightMap, east, south), south);
}

function writeTileColors(
  colors: Float32Array,
  offset: number,
  terrainId: number,
  season: SeasonIndex,
): void {
  writeTerrainColor(colors, offset, terrainId, season);
  writeTerrainColor(colors, offset + 3, terrainId, season);
  writeTerrainColor(colors, offset + 6, terrainId, season);
  writeTerrainColor(colors, offset + 9, terrainId, season);
}

function writeTileNormals(normals: Float32Array, offset: number): void {
  writeVertex(normals, offset, 0, 1, 0);
  writeVertex(normals, offset + 3, 0, 1, 0);
  writeVertex(normals, offset + 6, 0, 1, 0);
  writeVertex(normals, offset + 9, 0, 1, 0);
}

function writeTileIndices(
  indices: Uint16Array | Uint32Array,
  offset: number,
  vertexOffset: number,
): void {
  indices[offset] = vertexOffset;
  indices[offset + 1] = vertexOffset + 2;
  indices[offset + 2] = vertexOffset + 1;
  indices[offset + 3] = vertexOffset + 1;
  indices[offset + 4] = vertexOffset + 2;
  indices[offset + 5] = vertexOffset + 3;
}

function writeVertex(
  positions: Float32Array,
  offset: number,
  x: number,
  y: number,
  z: number,
): void {
  positions[offset] = x;
  positions[offset + 1] = y;
  positions[offset + 2] = z;
}

function validateMeshInput(input: Omit<TerrainMeshBuildInput, "heightMap">): void {
  if (!Number.isInteger(input.width) || input.width <= 0) {
    throw new RangeError(`terrain width must be a positive integer (got ${input.width})`);
  }
  if (!Number.isInteger(input.height) || input.height <= 0) {
    throw new RangeError(`terrain height must be a positive integer (got ${input.height})`);
  }
  if (input.terrain.length !== input.width * input.height) {
    throw new RangeError(
      `terrain length ${input.terrain.length} does not match ${input.width}×${input.height}`,
    );
  }
}
