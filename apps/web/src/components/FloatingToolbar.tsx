import React from 'react';
import { STROKE_COLORS } from '../canvas/elementModels';
import type { ToolId } from '../canvas/types';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface FloatingToolbarProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

const TOOLS: ReadonlyArray<{ id: ToolId; label: string; key: string }> = [
  { id: 'select', label: 'Select', key: 'V' },
  { id: 'pan', label: 'Hand', key: 'H' },
  { id: 'pen', label: 'Pen', key: 'P' },
  { id: 'highlighter', label: 'Highlighter', key: 'M' },
  { id: 'eraser', label: 'Eraser', key: 'E' },
  { id: 'line', label: 'Line', key: 'L' },
  { id: 'arrow', label: 'Arrow / Connector', key: 'A' },
  { id: 'rect', label: 'Rectangle', key: 'R' },
  { id: 'round', label: 'Rounded rect', key: 'U' },
  { id: 'ellipse', label: 'Ellipse', key: 'O' },
  { id: 'triangle', label: 'Triangle', key: 'G' },
  { id: 'diamond', label: 'Diamond', key: 'D' },
  { id: 'star', label: 'Star', key: 'W' },
  { id: 'text', label: 'Text', key: 'T' },
  { id: 'sticky', label: 'Sticky note', key: 'S' },
  { id: 'frame', label: 'Frame', key: 'F' },
];

export function FloatingToolbar({ session, snapshot }: FloatingToolbarProps) {
  return (
    <div
      className="sb-float absolute left-2.5 right-2.5 top-2.5 z-20 mx-auto flex w-fit max-w-[calc(100%-20px)] flex-wrap items-center justify-center gap-0.5 px-2 py-1.5"
      role="toolbar"
      aria-label="Whiteboard tools"
    >
      {TOOLS.map((t) => {
        const active = snapshot.activeTool === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => session.setTool(t.id)}
            title={`${t.label} (${t.key})`}
            aria-label={t.label}
            aria-pressed={active}
            className={`sb-btn sb-btn-ghost h-8 w-8 p-0 ${active ? 'sb-btn-active' : ''}`}
          >
            <SvgIcon paths={TOOL_ICONS[t.id]} size={16} />
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => session.toggleArchDrawer()}
        title="System Design Nodes (N)"
        aria-label="System Design Nodes"
        aria-expanded={snapshot.archDrawerOpen}
        className={`sb-btn sb-btn-ghost h-8 gap-1 px-2 text-[12px] font-semibold ${
          snapshot.archDrawerOpen || snapshot.activeTool === 'arch_node' ? 'sb-btn-active' : ''
        }`}
      >
        <SvgIcon paths={TOOL_ICONS.arch_node} size={16} />
        <span className="hidden 2xl:inline">Nodes</span>
      </button>

      <span className="mx-0.5 h-5 w-px" style={{ background: 'var(--sb-line)' }} />

      <button
        type="button"
        onClick={() => session.toggleFill()}
        className={`sb-btn sb-btn-ghost h-7 px-2 text-[12px] font-semibold ${
          snapshot.fillEnabled ? 'sb-btn-active' : ''
        }`}
        aria-pressed={snapshot.fillEnabled}
        title="Toggle shape fill"
      >
        Fill
      </button>

      <div className="mx-0.5 flex items-center gap-1">
        {STROKE_COLORS.map((c) => {
          const active = snapshot.strokeColor === c;
          return (
            <button
              key={c}
              type="button"
              onClick={() => session.setStrokeColor(c)}
              aria-label={`Colour ${c}`}
              title={c}
              className="h-[18px] w-[18px] cursor-pointer rounded-full border-0 p-0 transition-transform hover:scale-110"
              style={{
                background: c,
                outline: active ? '2px solid var(--sb-blue)' : '1px solid rgba(0,0,0,0.12)',
                outlineOffset: active ? 2 : 0,
              }}
            />
          );
        })}
      </div>

      <input
        type="range"
        min={2}
        max={14}
        value={snapshot.strokeWidth}
        onChange={(e) => session.setStrokeWidth(Number(e.target.value))}
        aria-label="Stroke width"
        title={`Stroke width: ${snapshot.strokeWidth}px`}
        className="mx-0.5 w-14 cursor-pointer accent-[#4438d6]"
      />

      <span className="mx-0.5 h-5 w-px" style={{ background: 'var(--sb-line)' }} />

      <button
        type="button"
        className="sb-btn sb-btn-ghost h-8 w-8 p-0"
        disabled={!snapshot.canUndo}
        onClick={() => session.undo()}
        title="Undo (Ctrl+Z)"
        aria-label="Undo"
      >
        <SvgIcon paths={TOOL_ICONS.undo} size={16} />
      </button>
      <button
        type="button"
        className="sb-btn sb-btn-ghost h-8 w-8 p-0"
        disabled={!snapshot.canRedo}
        onClick={() => session.redo()}
        title="Redo (Ctrl+Y)"
        aria-label="Redo"
      >
        <SvgIcon paths={TOOL_ICONS.redo} size={16} />
      </button>
      <button
        type="button"
        className="sb-btn sb-btn-ghost sb-btn-danger h-8 px-2 text-[12px] font-semibold"
        onClick={() => session.clearBoard()}
        title="Clear board"
      >
        Clear
      </button>
    </div>
  );
}
