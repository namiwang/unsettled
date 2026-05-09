import { describe, expect, it } from "vitest";

import { createCamera } from "../../src/render/camera";
import {
  applyTouchCameraGesture,
  TOUCH_LONG_PRESS_MS,
  TouchGestureTracker,
} from "../../src/ui/input/touch";

describe("touch input gestures", () => {
  it("recognizes tap and 500ms long press", () => {
    const tracker = new TouchGestureTracker();
    tracker.pointerDown({ pointerId: 1, x: 20, y: 30 }, 0);
    expect(tracker.advance(TOUCH_LONG_PRESS_MS - 1)).toEqual([]);
    expect(tracker.advance(TOUCH_LONG_PRESS_MS)).toEqual([
      { type: "longPress", point: { x: 20, y: 30 } },
    ]);
    expect(tracker.pointerUp(1)).toEqual([]);

    tracker.pointerDown({ pointerId: 2, x: 12, y: 14 }, 1000);
    expect(tracker.pointerUp(2)).toEqual([{ type: "tap", point: { x: 12, y: 14 } }]);
  });

  it("normalizes pinch zoom and two-finger pan into clamped camera updates", () => {
    const tracker = new TouchGestureTracker();
    const camera = createCamera();
    const bounds = { width: 2048, height: 2048 };
    const viewport = { width: 800, height: 600 };

    tracker.pointerDown({ pointerId: 1, x: 100, y: 100 }, 0);
    tracker.pointerDown({ pointerId: 2, x: 200, y: 100 }, 0);
    const gestures = tracker.pointerMove({ pointerId: 2, x: 240, y: 120 });
    for (const gesture of gestures) {
      if (gesture.type === "pinchZoom" || gesture.type === "twoFingerPan") {
        applyTouchCameraGesture(camera, gesture, bounds, viewport);
      }
    }

    expect(camera.zoom).toBeGreaterThanOrEqual(0.5);
    expect(camera.zoom).toBeLessThanOrEqual(2);
    expect(camera.x).not.toBe(0);
    expect(camera.y).not.toBe(0);
  });
});
