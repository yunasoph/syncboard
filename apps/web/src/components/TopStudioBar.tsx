import React, { useEffect, useRef, useState } from 'react';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface TopStudioBarProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function TopStudioBar({ session, snapshot }: TopStudioBarProps) {
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(snapshot.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setTitleDraft(snapshot.title);
  }, [snapshot.title]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const commitTitle = () => {
    setEditingTitle(false);
    session.setTitle(titleDraft);
  };

  return (
    <header className="sb-panel fixed top-3 left-3 right-3 z-20 flex h-[56px] items-center gap-2 px-3">
      {/* Brand mark + title */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-white"
          style={{ background: 'var(--sb-blue)' }}
          aria-hidden="true"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="8" height="7" rx="2" />
            <rect x="13" y="13" width="8" height="7" rx="2" />
            <path d="M11 7.5h3a2 2 0 0 1 2 2V13" />
          </svg>
        </div>
        <span className="font-display hidden text-[18px] font-bold sm:inline">SyncBoard</span>
        <span className="hidden h-5 w-px sm:inline-block" style={{ background: 'var(--sb-line)' }} />
        {editingTitle ? (
          <input
            autoFocus
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitTitle();
              if (e.key === 'Escape') {
                setTitleDraft(snapshot.title);
                setEditingTitle(false);
              }
            }}
            className="h-8 w-44 rounded-lg border px-2 text-sm font-medium outline-none sm:w-56"
            style={{
              background: 'var(--sb-surface-subtle)',
              borderColor: 'var(--sb-blue)',
              color: 'var(--sb-ink)',
            }}
            aria-label="Board title"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditingTitle(true)}
            className="sb-btn h-8 max-w-[180px] truncate px-2 text-sm font-medium sm:max-w-[240px]"
            title="Click to rename board"
          >
            <span className="truncate">{snapshot.title}</span>
          </button>
        )}
      </div>

      {/* Live local-first sync + deterministic hash pill */}
      <div
        className="hidden items-center gap-2 rounded-full border px-2.5 py-1 text-xs md:flex"
        style={{
          background: 'var(--sb-surface-subtle)',
          borderColor: 'var(--sb-line)',
          color: 'var(--sb-mute)',
        }}
        title={`Deterministic SHA-256 board hash: ${snapshot.boardHash}`}
      >
        <span
          className="h-2 w-2 rounded-full"
          style={{ background: 'var(--sb-mint)' }}
          aria-hidden="true"
        />
        <span className="font-medium">{snapshot.syncStatus.label}</span>
        <span className="h-3 w-px" style={{ background: 'var(--sb-line)' }} />
        <span className="font-mono-tab" style={{ color: 'var(--sb-ink)' }}>
          #{snapshot.shortHash}
        </span>
        <span className="hidden lg:inline">· {snapshot.elementCount} items</span>
      </div>

      <div className="flex-1" />

      {/* Undo / Redo */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="sb-btn h-9 w-9"
          disabled={!snapshot.canUndo}
          onClick={() => session.undo()}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <SvgIcon paths={TOOL_ICONS.undo} size={17} />
        </button>
        <button
          type="button"
          className="sb-btn h-9 w-9"
          disabled={!snapshot.canRedo}
          onClick={() => session.redo()}
          title="Redo (Ctrl+Y)"
          aria-label="Redo"
        >
          <SvgIcon paths={TOOL_ICONS.redo} size={17} />
        </button>
      </div>

      <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />

      {/* Board Actions & Stress Benchmark Popover */}
      <div ref={menuRef} className="relative">
        <button
          type="button"
          className="sb-btn sb-btn-subtle h-9 px-3 text-[13px] font-semibold"
          onClick={() => setMenuOpen((v) => !v)}
          aria-expanded={menuOpen}
        >
          <SvgIcon paths={TOOL_ICONS.sparkles} size={16} />
          <span className="hidden sm:inline">Studio</span>
          <SvgIcon paths={TOOL_ICONS.chevronDown} size={14} />
        </button>
        {menuOpen && (
          <div
            className="sb-panel sb-popover-enter fixed right-3 top-[74px] z-40 w-64 p-1.5 sm:absolute sm:right-0 sm:top-11"
            role="menu"
          >
            <button
              type="button"
              className="sb-btn w-full justify-between px-3 py-2 text-left text-[13px]"
              onClick={() => {
                session.seedStress1500();
                setMenuOpen(false);
              }}
            >
              <span>Seed 1,500 objects</span>
              <span className="font-mono-tab text-[11px]" style={{ color: 'var(--sb-blue)' }}>
                60fps
              </span>
            </button>
            <button
              type="button"
              className="sb-btn w-full justify-start px-3 py-2 text-left text-[13px]"
              onClick={() => {
                session.loadRateLimiterStarter();
                setMenuOpen(false);
              }}
            >
              Load rate limiter starter
            </button>
            <button
              type="button"
              className="sb-btn w-full justify-between px-3 py-2 text-left text-[13px]"
              onClick={() => {
                session.togglePerfHud();
                setMenuOpen(false);
              }}
            >
              <span>FPS &amp; R-tree HUD</span>
              <span
                className="text-[11px] font-semibold"
                style={{ color: snapshot.showPerfHud ? 'var(--sb-mint)' : 'var(--sb-mute)' }}
              >
                {snapshot.showPerfHud ? 'ON' : 'OFF'}
              </span>
            </button>
            <div className="my-1 h-px" style={{ background: 'var(--sb-line)' }} />
            <button
              type="button"
              className="sb-btn w-full justify-start px-3 py-2 text-left text-[13px]"
              style={{ color: 'var(--sb-coral)' }}
              onClick={() => {
                session.clearBoard();
                setMenuOpen(false);
              }}
            >
              <SvgIcon paths={TOOL_ICONS.trash} size={15} />
              <span>Clear board</span>
            </button>
          </div>
        )}
      </div>

      {/* Theme toggle */}
      <button
        type="button"
        className="sb-btn h-9 w-9"
        onClick={() => session.toggleTheme()}
        title={snapshot.theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        aria-label="Toggle color theme"
      >
        <SvgIcon paths={snapshot.theme === 'light' ? TOOL_ICONS.moon : TOOL_ICONS.sun} size={17} />
      </button>

      {/* Keyboard shortcuts */}
      <button
        type="button"
        className="sb-btn h-9 w-9"
        onClick={() => session.setShortcutsOpen(true)}
        title="Keyboard shortcuts (?)"
        aria-label="Keyboard shortcuts"
      >
        <SvgIcon paths={TOOL_ICONS.help} size={17} />
      </button>
    </header>
  );
}
