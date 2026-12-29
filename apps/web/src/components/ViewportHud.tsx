import React from 'react';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';

interface ViewportHudProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function ViewportHud({ session, snapshot }: ViewportHudProps) {
  const pct = Math.round(snapshot.zoom * 100);
  const { fps, visibleCount, totalCount, frameTimeMs } = snapshot.telemetry;

  return (
    <div className="absolute bottom-3 right-3 z-20 flex flex-wrap items-center justify-end gap-2">
      {snapshot.showPerfHud && (
        <div
          className="sb-float font-mono-tab flex h-[38px] items-center gap-2 px-3 text-[11.5px]"
          aria-live="polite"
        >
          <span
            className="font-semibold"
            style={{
              color: fps >= 50 ? 'var(--sb-green)' : fps >= 30 ? 'var(--sb-amber)' : 'var(--sb-red)',
            }}
          >
            {fps} FPS
          </span>
          <span className="h-3.5 w-px" style={{ background: 'var(--sb-line)' }} />
          <span>
            {visibleCount} / {totalCount} visible
          </span>
          <span className="hidden h-3.5 w-px sm:inline-block" style={{ background: 'var(--sb-line)' }} />
          <span className="hidden sm:inline" style={{ color: 'var(--sb-mute)' }}>
            {frameTimeMs}ms draw
          </span>
        </div>
      )}

      <div className="sb-float flex h-[38px] items-center gap-0.5 px-1.5">
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0 text-base"
          onClick={() => session.zoomBy(1 / 1.2, window.innerWidth * 0.72, window.innerHeight - 60)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost font-mono-tab h-7 min-w-[48px] px-1.5 text-[12px] font-medium"
          onClick={() => session.resetZoom(window.innerWidth * 0.72, window.innerHeight - 60)}
          title="Reset view"
          aria-label="Reset view"
        >
          {pct}%
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0 text-base"
          onClick={() => session.zoomBy(1.2, window.innerWidth * 0.72, window.innerHeight - 60)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          +
        </button>
        <span className="mx-0.5 h-4 w-px" style={{ background: 'var(--sb-line)' }} />
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 px-2 text-[12px] font-semibold"
          onClick={() => session.fitToContent()}
          title="Fit all elements"
        >
          Fit
        </button>
      </div>
    </div>
  );
}
