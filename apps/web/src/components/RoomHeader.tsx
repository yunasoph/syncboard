import React, { useEffect, useState } from 'react';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { BrandMark, SvgIcon, TOOL_ICONS } from './Icons';

interface RoomHeaderProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
  panelOpen: boolean;
  chaosOpen: boolean;
  onToggleChaos: () => void;
  onToggleHistory: () => void;
  onTogglePanel: () => void;
  onOpenTemplates: () => void;
  onOpenAi: () => void;
  onOpenExport: () => void;
  onCopyRoomCode: () => void;
  onRenameRoom: (title: string) => void;
  onLeave: () => void;
}

export function RoomHeader({
  session,
  snapshot,
  panelOpen,
  chaosOpen,
  onToggleChaos,
  onToggleHistory,
  onTogglePanel,
  onOpenTemplates,
  onOpenAi,
  onOpenExport,
  onCopyRoomCode,
  onRenameRoom,
  onLeave,
}: RoomHeaderProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(snapshot.title);

  useEffect(() => {
    setDraft(snapshot.title);
  }, [snapshot.title]);

  const commitTitle = () => {
    setEditing(false);
    const cleaned = draft.trim() || 'Untitled room';
    session.setTitle(cleaned);
    onRenameRoom(cleaned);
  };

  return (
    <header className="sb-header z-20 h-[52px] shrink-0 gap-1.5 overflow-x-auto px-3 py-1.5">
      <button
        type="button"
        onClick={onLeave}
        className="flex shrink-0 cursor-pointer items-center gap-2 border-0 bg-transparent p-0"
        title="Back to dashboard"
      >
        <BrandMark size={26} />
        <b className="text-[18px] font-bold tracking-tight">SyncBoard</b>
      </button>

      <span className="h-5 w-px shrink-0" style={{ background: 'var(--sb-line)' }} />

      {editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitTitle();
            if (e.key === 'Escape') {
              setDraft(snapshot.title);
              setEditing(false);
            }
          }}
          className="sb-input h-8 w-40 shrink-0 px-2 py-1 text-[13px]"
          aria-label="Room name"
        />
      ) : (
        <button
          type="button"
          className="sb-btn sb-btn-ghost max-w-[150px] shrink-0 px-2 py-1 text-[13.5px] font-medium"
          onClick={() => setEditing(true)}
          title="Click to rename room"
        >
          <span className="truncate">{snapshot.title}</span>
        </button>
      )}

      <button
        type="button"
        className="sb-btn font-mono-tab shrink-0 px-2 py-1 text-[11.5px] font-medium"
        onClick={onCopyRoomCode}
        title="Copy room ID"
        aria-label="Copy room ID"
      >
        {snapshot.roomCode}
      </button>

      <button
        type="button"
        className="sb-btn sb-btn-ghost hidden shrink-0 items-center gap-1.5 rounded-full px-2 py-1 text-[11.5px] min-[1180px]:inline-flex"
        style={{ color: 'var(--sb-mute)' }}
        onClick={() => session.togglePerfHud()}
        title={`Sync: ${snapshot.syncStatus.label} · SHA-256: ${snapshot.boardHash} (click for FPS HUD)`}
      >
        <span
          className="h-2 w-2 rounded-full"
          style={{
            background:
              snapshot.syncStatus.state === 'synced' || snapshot.syncStatus.state === 'local-only'
                ? 'var(--sb-green)'
                : snapshot.syncStatus.state === 'connecting'
                  ? 'var(--sb-amber)'
                  : 'var(--sb-red)',
          }}
        />
        <span className="font-medium" style={{ color: 'var(--sb-ink)' }}>
          {snapshot.syncStatus.label}
        </span>
        <span className="h-3 w-px" style={{ background: 'var(--sb-line)' }} />
        <span className="font-mono-tab" style={{ color: 'var(--sb-ink)' }}>
          #{snapshot.shortHash}
        </span>
        <span>· {snapshot.elementCount}</span>
      </button>

      <div className="min-w-2 flex-1" />

      <button
        type="button"
        className={`sb-btn shrink-0 px-2 py-1.5 text-[12.5px] font-semibold ${chaosOpen ? 'sb-btn-active' : ''}`}
        onClick={onToggleChaos}
        title="Split-Screen Offline Chaos Mode"
      >
        Chaos
      </button>
      <button
        type="button"
        className={`sb-btn shrink-0 px-2 py-1.5 text-[12.5px] font-semibold ${snapshot.timeTravel.active ? 'sb-btn-active' : ''}`}
        onClick={onToggleHistory}
        title="Time-Travel Replay Scrubber"
      >
        History
      </button>
      <button type="button" className="sb-btn shrink-0 px-2 py-1.5 text-[12.5px]" onClick={onOpenTemplates}>
        Templates
      </button>
      <button type="button" className="sb-btn shrink-0 px-2 py-1.5 text-[12.5px]" onClick={onOpenAi}>
        <SvgIcon paths={TOOL_ICONS.sparkles} size={13} />
        <span>AI</span>
      </button>
      <button type="button" className="sb-btn shrink-0 px-2 py-1.5 text-[12.5px]" onClick={onOpenExport}>
        Export
      </button>
      <button
        type="button"
        className={`sb-btn shrink-0 px-2 py-1.5 text-[12.5px] ${snapshot.locked ? 'sb-btn-active' : ''}`}
        onClick={() => session.toggleLocked()}
        title={snapshot.locked ? 'Unlock board' : 'Lock board'}
      >
        <SvgIcon paths={snapshot.locked ? TOOL_ICONS.lock : TOOL_ICONS.unlock} size={13} />
        <span className="hidden min-[1200px]:inline">{snapshot.locked ? 'Unlock' : 'Lock'}</span>
      </button>
      <button
        type="button"
        className="sb-btn shrink-0 px-2 py-1.5 text-[12.5px]"
        onClick={onTogglePanel}
        title={panelOpen ? 'Hide side panel' : 'Show side panel'}
      >
        <SvgIcon paths={TOOL_ICONS.panel} size={13} />
        <span className="hidden min-[1200px]:inline">{panelOpen ? 'Panel' : 'Panel'}</span>
      </button>
      <button
        type="button"
        className="sb-btn sb-btn-ghost h-8 w-8 shrink-0 p-0"
        onClick={() => session.toggleTheme()}
        title={snapshot.theme === 'light' ? 'Dark mode' : 'Light mode'}
        aria-label="Toggle color theme"
      >
        <SvgIcon paths={snapshot.theme === 'light' ? TOOL_ICONS.moon : TOOL_ICONS.sun} size={15} />
      </button>
      <button
        type="button"
        className="sb-btn sb-btn-ghost h-8 w-8 shrink-0 p-0"
        onClick={() => session.setShortcutsOpen(true)}
        title="Keyboard shortcuts (?)"
        aria-label="Keyboard shortcuts"
      >
        <SvgIcon paths={TOOL_ICONS.help} size={15} />
      </button>
      <button type="button" className="sb-btn sb-btn-danger shrink-0 px-2 py-1.5 text-[12.5px]" onClick={onLeave}>
        Leave
      </button>
    </header>
  );
}
