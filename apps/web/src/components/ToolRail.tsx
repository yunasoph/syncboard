import React from 'react';
import type { ToolId } from '../canvas/types';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface ToolRailProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

interface ToolItem {
  id: ToolId;
  label: string;
  shortcut: string;
  dividerBefore?: boolean;
}

const RAIL_TOOLS: readonly ToolItem[] = [
  { id: 'select', label: 'Select', shortcut: 'V' },
  { id: 'pan', label: 'Hand / Pan', shortcut: 'H' },
  { id: 'pen', label: 'Pen', shortcut: 'P', dividerBefore: true },
  { id: 'highlighter', label: 'Highlighter', shortcut: 'M' },
  { id: 'eraser', label: 'Eraser', shortcut: 'E' },
  { id: 'rect', label: 'Rectangle', shortcut: 'R', dividerBefore: true },
  { id: 'ellipse', label: 'Ellipse', shortcut: 'O' },
  { id: 'diamond', label: 'Diamond', shortcut: 'D' },
  { id: 'line', label: 'Line', shortcut: 'L' },
  { id: 'arrow', label: 'Smart Connector', shortcut: 'A', dividerBefore: true },
  { id: 'sticky', label: 'Sticky Note', shortcut: 'S' },
  { id: 'text', label: 'Text', shortcut: 'T' },
  { id: 'frame', label: 'Frame', shortcut: 'F' },
];

export function ToolRail({ session, snapshot }: ToolRailProps) {
  return (
    <nav
      className="sb-panel fixed left-3 top-[80px] z-20 flex max-h-[calc(100dvh-160px)] flex-col gap-0.5 overflow-y-auto p-1.5 sb-scroll max-md:bottom-3 max-md:right-3 max-md:top-auto max-md:max-h-none max-md:flex-row max-md:overflow-x-auto"
      aria-label="Drawing tools"
    >
      {RAIL_TOOLS.map((item) => {
        const isActive = snapshot.activeTool === item.id;
        return (
          <React.Fragment key={item.id}>
            {item.dividerBefore && (
              <div
                className="mx-1.5 my-1 h-px shrink-0 max-md:mx-1 max-md:my-1.5 max-md:h-auto max-md:w-px"
                style={{ background: 'var(--sb-line)' }}
              />
            )}
            <button
              type="button"
              onClick={() => session.setTool(item.id)}
              title={`${item.label} (${item.shortcut})`}
              aria-label={item.label}
              aria-pressed={isActive}
              className={`sb-btn group relative h-9 w-9 shrink-0 ${isActive ? 'sb-btn-active' : ''}`}
            >
              <SvgIcon paths={TOOL_ICONS[item.id]} size={18} />
              <span
                className="pointer-events-none absolute bottom-0.5 right-0.5 hidden text-[8.5px] font-semibold opacity-60 md:block"
                style={{ color: isActive ? '#ffffff' : 'var(--sb-mute)' }}
              >
                {item.shortcut}
              </span>
            </button>
          </React.Fragment>
        );
      })}

      <div
        className="mx-1.5 my-1 h-px shrink-0 max-md:mx-1 max-md:my-1.5 max-md:h-auto max-md:w-px"
        style={{ background: 'var(--sb-line)' }}
      />

      <button
        type="button"
        onClick={() => session.toggleArchDrawer()}
        title="System Design Nodes (N)"
        aria-label="System Design Nodes"
        aria-expanded={snapshot.archDrawerOpen}
        className={`sb-btn relative h-9 w-9 shrink-0 ${
          snapshot.archDrawerOpen || snapshot.activeTool === 'arch_node' ? 'sb-btn-active' : ''
        }`}
      >
        <SvgIcon paths={TOOL_ICONS.arch_node} size={18} />
        <span
          className="pointer-events-none absolute bottom-0.5 right-0.5 hidden text-[8.5px] font-semibold opacity-60 md:block"
          style={{
            color:
              snapshot.archDrawerOpen || snapshot.activeTool === 'arch_node'
                ? '#ffffff'
                : 'var(--sb-mute)',
          }}
        >
          N
        </span>
      </button>
    </nav>
  );
}
