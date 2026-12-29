import React, { useMemo, useState } from 'react';
import { ARCH_CATEGORIES, ARCH_NODE_CATALOG } from '../nodes/catalog';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface ArchNodeDrawerProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function ArchNodeDrawer({ session, snapshot }: ArchNodeDrawerProps) {
  const [query, setQuery] = useState('');

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ARCH_CATEGORIES.map((category) => ({
      category,
      items: ARCH_NODE_CATALOG.filter(
        (node) =>
          node.category === category &&
          (!q ||
            node.title.toLowerCase().includes(q) ||
            node.shortLabel.toLowerCase().includes(q) ||
            node.defaultTechTag.toLowerCase().includes(q)),
      ),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  if (!snapshot.archDrawerOpen) return null;

  return (
    <div
      className="sb-float sb-popover-enter absolute left-3 top-[62px] z-30 flex max-h-[calc(100%-84px)] w-[276px] flex-col gap-2.5 p-3"
      aria-label="System design nodes"
    >
      <div className="flex items-center justify-between">
        <div>
          <h3 className="m-0 text-[15px] font-bold">System Design Nodes</h3>
          <p className="m-0 text-[11.5px]" style={{ color: 'var(--sb-mute)' }}>
            Pick a node, then click the board
          </p>
        </div>
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          onClick={() => session.closeArchDrawer()}
          aria-label="Close architecture drawer"
        >
          <SvgIcon paths={TOOL_ICONS.close} size={15} />
        </button>
      </div>

      <div
        className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
        style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)' }}
      >
        <SvgIcon paths={TOOL_ICONS.search} size={14} className="shrink-0 opacity-60" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Redis, Kafka, VPC..."
          className="w-full border-0 bg-transparent text-[13px] outline-none"
        />
      </div>

      <div className="sb-scroll flex flex-col gap-3 overflow-y-auto pr-0.5">
        {grouped.map((group) => (
          <div key={group.category} className="flex flex-col gap-1">
            <div
              className="px-1 text-[10.5px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--sb-mute)' }}
            >
              {group.category}
            </div>
            <div className="grid grid-cols-1 gap-1">
              {group.items.map((node) => {
                const selected =
                  snapshot.activeTool === 'arch_node' && snapshot.activeArchKind === node.kind;
                return (
                  <button
                    key={node.kind}
                    type="button"
                    onClick={() => session.pickArchNodeKind(node.kind)}
                    className={`sb-btn sb-btn-ghost w-full justify-start gap-2.5 rounded-lg px-2 py-1.5 text-left ${
                      selected ? 'ring-2' : ''
                    }`}
                    style={selected ? { background: 'var(--sb-blue-soft)' } : undefined}
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-white"
                      style={{ background: node.color }}
                    >
                      <SvgIcon paths={node.iconPaths} size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold leading-tight">
                        {node.title}
                      </span>
                      <span
                        className="block truncate text-[11px]"
                        style={{ color: 'var(--sb-mute)' }}
                      >
                        {node.defaultTechTag} · {node.defaultMetric}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {grouped.length === 0 && (
          <p className="py-4 text-center text-xs" style={{ color: 'var(--sb-mute)' }}>
            No nodes match &ldquo;{query}&rdquo;
          </p>
        )}
      </div>
    </div>
  );
}
