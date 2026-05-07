import { RENDER_BUDGET_FRAMES, RENDER_BUDGET_MS } from "./constants";

export interface RenderStatsSample {
  now: number;
  frameMs: number;
  renderMs: number;
  simMs: number;
}

export interface RenderStatsSnapshot {
  fps: number;
  renderMs: number;
  simMs: number;
  frames: number;
  overBudget: boolean;
}

export interface RenderStatsSampler {
  record(sample: RenderStatsSample): RenderStatsSnapshot;
  read(): RenderStatsSnapshot;
  reset(): void;
}

export interface RenderStatsOptions {
  windowSize?: number;
  renderBudgetMs?: number;
  overBudgetFrames?: number;
  warn?: (message: string) => void;
}

const DEFAULT_WINDOW_SIZE = 60;
const EMA_ALPHA = 0.2;

export function createRenderStatsSampler(options: RenderStatsOptions = {}): RenderStatsSampler {
  const windowSize = options.windowSize ?? DEFAULT_WINDOW_SIZE;
  const budget = options.renderBudgetMs ?? RENDER_BUDGET_MS;
  const budgetFrames = options.overBudgetFrames ?? RENDER_BUDGET_FRAMES;
  const warn = options.warn ?? console.warn;
  let frameMsWindow: number[] = [];
  let renderMs = 0;
  let simMs = 0;
  let frames = 0;
  let consecutiveOverBudget = 0;
  let recoveryFrames = 0;
  let warned = false;

  function snapshot(): RenderStatsSnapshot {
    const avgFrameMs = average(frameMsWindow);
    return {
      fps: avgFrameMs > 0 ? 1000 / avgFrameMs : 0,
      renderMs,
      simMs,
      frames,
      overBudget: consecutiveOverBudget >= budgetFrames,
    };
  }

  return {
    record(sample: RenderStatsSample): RenderStatsSnapshot {
      frames += 1;
      if (sample.frameMs > 0) {
        frameMsWindow = pushWindow(frameMsWindow, sample.frameMs, windowSize);
      }
      renderMs = frames === 1 ? sample.renderMs : ema(renderMs, sample.renderMs);
      simMs = frames === 1 ? sample.simMs : ema(simMs, sample.simMs);

      if (sample.renderMs > budget) {
        consecutiveOverBudget += 1;
        recoveryFrames = 0;
        if (!warned && consecutiveOverBudget >= budgetFrames) {
          warned = true;
          warn(
            `Render budget exceeded: ${sample.renderMs.toFixed(2)} ms for ${budgetFrames} consecutive frames. Check overlays and zoom level.`,
          );
        }
      } else {
        consecutiveOverBudget = 0;
        recoveryFrames += 1;
        if (recoveryFrames >= windowSize) warned = false;
      }

      return snapshot();
    },
    read: snapshot,
    reset(): void {
      frameMsWindow = [];
      renderMs = 0;
      simMs = 0;
      frames = 0;
      consecutiveOverBudget = 0;
      recoveryFrames = 0;
      warned = false;
    },
  };
}

function ema(previous: number, next: number): number {
  return EMA_ALPHA * next + (1 - EMA_ALPHA) * previous;
}

function pushWindow(values: number[], next: number, limit: number): number[] {
  if (values.length < limit) return [...values, next];
  return [...values.slice(1), next];
}

function average(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
