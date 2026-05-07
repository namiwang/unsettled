export interface TileCoord {
  readonly x: number;
  readonly y: number;
}

export interface GotoCommand {
  readonly kind: "goto";
  readonly citizenId: number;
  readonly target: TileCoord;
}

export type SimCommand = GotoCommand;
