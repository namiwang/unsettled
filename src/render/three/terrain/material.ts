import { MeshLambertMaterial } from "three";

export function createTerrainMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    flatShading: true,
    vertexColors: true,
  });
  material.name = "terrain";
  return material;
}
