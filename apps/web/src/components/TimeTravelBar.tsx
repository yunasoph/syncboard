import React, { useEffect } from 'react';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';

interface TimeTravelBarProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function TimeTravelBar({ session, snapshot }: TimeTravelBarProps) {
  const tt = snapshot.timeTravel;

  useEffect(() => {
    if (!tt.active || !tt.playing) return;
    const opsPerSecond = 12 * tt.speed;
    const intervalMs = Math.max(24, Math.round(1000 / opsPerSecond));
    const timer = window.setInterval(() => {
      const current = session.getSnapshot().timeTravel;
      if (!current.active || !current.playing) return;
      if (current.opIndex >= current.totalOps) {
        session.toggleTimeTravelPlay();
      } else {
        session.setTimeTravelIndex(current.opIndex + 1);
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [tt.active, tt.playing, tt.speed, session]);

  if (!tt.active) return null;

  const opSummary = tt.lastOp
    ? `${tt.lastOp.clientId} · ${tt.lastOp.kind}.${tt.lastOp.field}`
    : tt.totalOps === 0
      ? 'No history recorded yet'
      : tt.opIndex === 0
        ? 'Initial empty canvas'
        : 'Snapshot base';

  return (
    <div
      className="sb-float sb-popover-enter absolute bottom-3 left-3 right-[210px] z-30 flex flex-wrap items-center gap-2.5 px-3 py-2 max-lg:right-3"
      role="region"
      aria-label="Time-travel replay scrubber"
    >
      <button
        type="button"
        className="sb-btn sb-btn-primary h-8 px-3 text-[12.5px] font-semibold"
        onClick={() => session.toggleTimeTravelPlay()}
        disabled={tt.loading || tt.totalOps === 0}
      >
        {tt.playing ? 'Pause' : tt.opIndex >= tt.totalOps && tt.totalOps > 0 ? 'Replay' : 'Play'}
      </button>

      <div
        className="flex items-center gap-0.5 rounded-lg p-0.5"
        style={{ background: 'var(--sb-surface-subtle)' }}
      >
        {([1, 2, 5] as const).map((speed) => (
          <button
            key={speed}
            type="button"
            className={`sb-btn sb-btn-ghost h-7 px-2 text-[11.5px] font-semibold ${
              tt.speed === speed ? 'sb-btn-active' : ''
            }`}
            onClick={() => session.setTimeTravelSpeed(speed)}
          >
            {speed}x
          </button>
        ))}
      </div>

      <input
        type="range"
        min={0}
        max={Math.max(0, tt.totalOps)}
        value={tt.opIndex}
        disabled={tt.loading}
        onChange={(e) => session.setTimeTravelIndex(Number(e.target.value))}
        aria-label="Replay operation index"
        className="min-w-[140px] flex-1 cursor-pointer accent-[#4438d6]"
      />

      <span className="font-mono-tab text-[12px] font-semibold" style={{ color: 'var(--sb-ink)' }}>
        Op {tt.opIndex} / {tt.totalOps}
      </span>

      <span
        className="hidden max-w-[200px] truncate rounded-full border px-2.5 py-0.5 text-[11.5px] xl:inline-block"
        style={{
          background: 'var(--sb-surface-subtle)',
          borderColor: 'var(--sb-line)',
          color: 'var(--sb-mute)',
        }}
        title={opSummary}
      >
        {tt.loading ? 'Loading history...' : opSummary}
      </span>

      <span
        className="font-mono-tab hidden rounded-full border px-2 py-0.5 text-[11.5px] font-medium md:inline-block"
        style={{
          background: 'rgba(217, 119, 6, 0.12)',
          borderColor: 'rgba(217, 119, 6, 0.35)',
          color: 'var(--sb-amber)',
        }}
        title={`Read-only projected SHA-256: ${tt.projectedHash}`}
      >
        #{tt.projectedHash.slice(0, 8)}
      </span>

      <button
        type="button"
        className="sb-btn h-8 px-2.5 text-[12.5px] font-semibold"
        onClick={() => session.exitTimeTravel()}
      >
        Exit replay
      </button>
    </div>
  );
}
