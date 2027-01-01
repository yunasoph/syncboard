import React from 'react';
import type { BoardSession } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface ShortcutsModalProps {
  open: boolean;
  session: BoardSession;
}

const GROUPS = [
  {
    title: 'Tools',
    items: [
      ['Select / Hand', 'V / H or Space'],
      ['Pen / Highlighter / Eraser', 'P / M / E'],
      ['Line / Arrow Connector', 'L / A'],
      ['Rect / Rounded Rect', 'R / U'],
      ['Ellipse / Triangle', 'O / G'],
      ['Diamond / Star', 'D / W'],
      ['Sticky / Text / Frame', 'S / T / F'],
      ['System Design Nodes', 'N'],
    ],
  },
  {
    title: 'Editing & Canvas',
    items: [
      ['Undo / Redo', 'Ctrl+Z / Ctrl+Y'],
      ['Copy / Paste / Duplicate', 'Ctrl+C / V / D'],
      ['Select All', 'Ctrl+A'],
      ['Delete Selected', 'Backspace'],
      ['Bring Forward / Back', '] / ['],
      ['Aspect Lock / 15° Snap', 'Shift + Drag'],
      ['Zoom to Cursor', 'Scroll Wheel'],
      ['AI Diagram Studio', 'Ctrl+K'],
      ['Shortcuts Cheat Sheet', '?'],
    ],
  },
] as const;

export function ShortcutsModal({ open, session }: ShortcutsModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(27, 29, 77, 0.44)', backdropFilter: 'blur(3px)' }}
      onClick={() => session.setShortcutsOpen(false)}
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard shortcuts"
    >
      <div
        className="sb-card sb-popover-enter w-full max-w-[600px] p-5"
        style={{ boxShadow: 'var(--sb-shadow-lg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="m-0 text-lg font-bold">Keyboard Shortcuts</h2>
            <p className="m-0 text-xs" style={{ color: 'var(--sb-mute)' }}>
              Fast single-key studio navigation
            </p>
          </div>
          <button
            type="button"
            className="sb-btn px-2.5 py-1 text-[13px]"
            onClick={() => session.setShortcutsOpen(false)}
            aria-label="Close shortcuts dialog"
          >
            <SvgIcon paths={TOOL_ICONS.close} size={15} />
            Close
          </button>
        </div>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          {GROUPS.map((group) => (
            <div key={group.title} className="flex flex-col gap-2">
              <div
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--sb-mute)' }}
              >
                {group.title}
              </div>
              <div className="flex flex-col gap-1.5">
                {group.items.map(([label, keys]) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 text-[13px]"
                    style={{ background: 'var(--sb-surface-subtle)' }}
                  >
                    <span>{label}</span>
                    <kbd className="sb-kbd shrink-0">{keys}</kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
