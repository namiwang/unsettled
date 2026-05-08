export interface ThreeRafGate {
  pause(): void;
  resume(): void;
  active(): boolean;
}

export function createThreeRafGate(initiallyActive = true): ThreeRafGate {
  let running = initiallyActive;
  return {
    pause(): void {
      running = false;
    },
    resume(): void {
      running = true;
    },
    active(): boolean {
      return running;
    },
  };
}
