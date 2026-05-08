export const DEFAULT_MAP_TILES = 64;
export const TILE_SIZE = 24;

export const RENDER_DPR_CAP = 2;

export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type ZoomStep = (typeof ZOOM_STEPS)[number];

export const MIN_ZOOM = ZOOM_STEPS[0];
export const MAX_ZOOM = ZOOM_STEPS[ZOOM_STEPS.length - 1];

export const CAMERA_KEY_PAN_PX = 50;
export const CAMERA_EDGE_SCROLL_MARGIN_PX = 24;
export const CAMERA_EDGE_SCROLL_SPEED_PX_PER_SECOND = 360;
export const RENDER_STATS_REFRESH_MS = 250;
export const RENDER_BUDGET_MS = 8;
export const RENDER_BUDGET_FRAMES = 10;
