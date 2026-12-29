import type { Bounds, Camera, Point } from './types';

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4.0;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function screenToWorld(screenX: number, screenY: number, camera: Camera): Point {
  return {
    x: (screenX - camera.offsetX) / camera.zoom,
    y: (screenY - camera.offsetY) / camera.zoom,
  };
}

export function worldToScreen(worldX: number, worldY: number, camera: Camera): Point {
  return {
    x: worldX * camera.zoom + camera.offsetX,
    y: worldY * camera.zoom + camera.offsetY,
  };
}

export function zoomAtScreenPoint(
  camera: Camera,
  screenX: number,
  screenY: number,
  nextZoomRaw: number,
): Camera {
  const nextZoom = clampZoom(nextZoomRaw);
  const ratio = nextZoom / camera.zoom;
  return {
    zoom: nextZoom,
    offsetX: screenX - (screenX - camera.offsetX) * ratio,
    offsetY: screenY - (screenY - camera.offsetY) * ratio,
  };
}

export function getViewportWorldBounds(
  camera: Camera,
  viewportWidth: number,
  viewportHeight: number,
  paddingPx = 0,
): Bounds {
  const min = screenToWorld(-paddingPx, -paddingPx, camera);
  const max = screenToWorld(viewportWidth + paddingPx, viewportHeight + paddingPx, camera);
  return {
    minX: min.x,
    minY: min.y,
    maxX: max.x,
    maxY: max.y,
  };
}

export function fitCameraToBounds(
  bounds: Bounds,
  viewportWidth: number,
  viewportHeight: number,
  padding = 96,
): Camera {
  const contentWidth = Math.max(1, bounds.maxX - bounds.minX);
  const contentHeight = Math.max(1, bounds.maxY - bounds.minY);
  const availWidth = Math.max(120, viewportWidth - padding * 2);
  const availHeight = Math.max(120, viewportHeight - padding * 2);
  const zoom = clampZoom(Math.min(1.15, availWidth / contentWidth, availHeight / contentHeight));
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerY = (bounds.minY + bounds.maxY) / 2;

  return {
    zoom,
    offsetX: viewportWidth / 2 - centerX * zoom,
    offsetY: viewportHeight / 2 - centerY * zoom,
  };
}
