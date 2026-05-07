import { Schema } from "effect";

export const RAW_MATERIAL_FLAGS = [
  "Wood",
  "Stone",
  "Iron",
  "Tool",
  "Fuel",
  "WoodFuel",
  "CoalFuel",
  "Health",
  "Clothing",
  "Textile",
  "Alcohol",
  "Edible",
  "Protein",
  "Fruit",
  "Vegetable",
  "Grain",
  "Construction",
  "Custom0",
  "Custom1",
  "Custom2",
  "Custom3",
  "Custom4",
  "Custom5",
  "Custom6",
  "Custom7",
  "Custom8",
  "Custom9",
] as const;

export const RAW_MATERIAL_SUB_FLAGS = [
  "WoodFuel",
  "CoalFuel",
  "Protein",
  "Fruit",
  "Vegetable",
  "Grain",
] as const;

export type RawMaterialFlag = (typeof RAW_MATERIAL_FLAGS)[number];
export type RawMaterialSubFlag = (typeof RAW_MATERIAL_SUB_FLAGS)[number];

export const RawMaterialFlagSchema = Schema.Literal(...RAW_MATERIAL_FLAGS);
export const RawMaterialSubFlagSchema = Schema.Literal(...RAW_MATERIAL_SUB_FLAGS);

const RAW_MATERIAL_FLAG_SET = new Set<string>(RAW_MATERIAL_FLAGS);

export function isRawMaterialFlag(value: string): value is RawMaterialFlag {
  return RAW_MATERIAL_FLAG_SET.has(value);
}
