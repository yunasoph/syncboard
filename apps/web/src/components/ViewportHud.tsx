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
    <div className="fixed bottom-3 left-3 z-20 flex items-center gap-2 max-md:bottom-[68px]">
      <div className="sb-panel flex h-[40px] items-center gap-1 px-1.5">
        <button
          type="button"
          className="sb-btn h-7 w-7 text-base"
          onClick={() => session.zoomBy(1 / 1.18, window.innerWidth, window.innerHeight)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          −
        </button>
        <button
          type="button"
          className="sb-btn font-mono-tab h-7 min-w-[50px] px-1.5 text-xs font-medium"
          onClick={() => session.resetZoom(window.innerWidth, window.innerHeight)}
          title="Reset zoom to 100%"
        >
          {pct}%
        </button>
        <button
          type="button"
          className="sb-btn h-7 w-7 text-base"
          onClick={() => session.zoomBy(1.18, window.innerWidth, window.innerHeight)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          +
        </button>
        <span className="mx-0.5 h-4 w-px" style={{ background: 'var(--sb-line)' }} />
        <button
          type="button"
          className="sb-btn h-7 px-2.5 text-xs font-semibold"
          onClick={() => session.fitToContent()}
          title="Fit all elements in view"
        >
          Fit
        </button>
      </div>

      {snapshot.showPerfHud && (
        <div
          className="sb-panel font-mono-tab flex h-[40px] items-center gap-2.5 px-3 text-[11.5px]"
          aria-live="polite"
        >
          <span
            className="font-semibold"
            style={{ color: fps >= 50 ? 'var(--sb-mint)' : fps >= 30 ? 'var(--sb-amber)' : 'var(--sb-coral)' }}
          >
            {fps} FPS
          </span>
          <span className="h-3.5 w-px" style={{ background: 'var(--sb-line)' }} />
          <span style={{ color: 'var(--sb-ink)' }}>
            {visibleCount} / {totalCount} visible
          </span>
          <span className="hidden h-3.5 w-px sm:inline-block" style={{ background: 'var(--sb-line)' }} />
          <span className="hidden sm:inline" style={{ color: 'var(--sb-mute)' }}>
            {frameTimeMs}ms draw
          </span>
        </div>
      )}
    </div>
  );
}
