import { describe, expect, it } from 'vitest';
import {
  fitCameraToBounds,
  getViewportWorldBounds,
  screenToWorld,
  worldToScreen,
  zoomAtScreenPoint,
} from '../src/canvas/camera';
import type { Camera } from '../src/canvas/types';

describe('Camera math', () => {
  it('round-trips screen <-> world coordinates accurately', () => {
    const cam: Camera = { offsetX: 140, offsetY: -85, zoom: 1.75 };
    const world = screenToWorld(420, 310, cam);
    const back = worldToScreen(world.x, world.y, cam);
    expect(back.x).toBeCloseTo(420, 6);
    expect(back.y).toBeCloseTo(310, 6);
  });

  it('keeps world point under cursor anchored during zoom', () => {
    const cam: Camera = { offsetX: 50, offsetY: 80, zoom: 1.0 };
    const anchorScreen = { x: 640, y: 360 };
    const before = screenToWorld(anchorScreen.x, anchorScreen.y, cam);
    const zoomed = zoomAtScreenPoint(cam, anchorScreen.x, anchorScreen.y, 2.2);
    const after = screenToWorld(anchorScreen.x, anchorScreen.y, zoomed);

    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('clamps zoom inside supported bounds', () => {
    const cam: Camera = { offsetX: 0, offsetY: 0, zoom: 1 };
    expect(zoomAtScreenPoint(cam, 0, 0, 99).zoom).toBe(4);
    expect(zoomAtScreenPoint(cam, 0, 0, 0.001).zoom).toBe(0.1);
  });

  it('computes viewport bounds and fits content centered', () => {
    const fitted = fitCameraToBounds({ minX: 0, minY: 0, maxX: 800, maxY: 400 }, 1280, 720, 80);
    const view = getViewportWorldBounds(fitted, 1280, 720);
    expect(view.minX).toBeLessThanOrEqual(0);
    expect(view.minY).toBeLessThanOrEqual(0);
    expect(view.maxX).toBeGreaterThanOrEqual(800);
    expect(view.maxY).toBeGreaterThanOrEqual(400);
  });
});
