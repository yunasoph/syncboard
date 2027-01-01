import React from 'react';
import type { BoardSyncStatus } from '../ports/boardSyncPort';

interface SyncStatusPillProps {
  status: BoardSyncStatus;
  shortHash: string;
  boardHash: string;
  elementCount: number;
  onClick: () => void;
}

export function SyncStatusPill({
  status,
  shortHash,
  boardHash,
  elementCount,
  onClick,
}: SyncStatusPillProps) {
  const dotColor =
    status.state === 'synced' || status.state === 'local-only'
      ? 'var(--sb-green)'
      : status.state === 'connecting'
        ? 'var(--sb-amber)'
        : 'var(--sb-red)';

  return (
    <button
      type="button"
      className="sb-btn sb-btn-ghost hidden shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-[11.5px] md:inline-flex"
      style={{
        color: 'var(--sb-mute)',
        borderColor: 'var(--sb-line)',
        background: 'var(--sb-surface-subtle)',
      }}
      onClick={onClick}
      title={`Sync: ${status.label} · SHA-256: ${boardHash} (click for FPS HUD)`}
      aria-label={`Sync status: ${status.label}`}
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dotColor }} />
      <span className="font-medium whitespace-nowrap" style={{ color: 'var(--sb-ink)' }}>
        {status.label}
      </span>
      <span className="hidden h-3 w-px min-[1240px]:inline-block" style={{ background: 'var(--sb-line)' }} />
      <span className="font-mono-tab hidden min-[1240px]:inline" style={{ color: 'var(--sb-ink)' }}>
        #{shortHash}
      </span>
      <span className="hidden min-[1240px]:inline">· {elementCount}</span>
    </button>
  );
}
