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
    <aside
      className="sb-panel sb-popover-enter fixed left-[68px] top-[80px] z-30 flex max-h-[calc(100dvh-160px)] w-[280px] flex-col gap-2.5 p-3 max-md:bottom-[72px] max-md:left-3 max-md:right-3 max-md:top-auto max-md:max-h-[55dvh] max-md:w-auto"
      aria-label="System design nodes"
    >
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-display m-0 text-[15px] font-bold">Architecture Nodes</h2>
          <p className="m-0 text-[11.5px]" style={{ color: 'var(--sb-mute)' }}>
            Pick a node, then click the canvas
          </p>
        </div>
        <button
          type="button"
          className="sb-btn h-7 w-7"
          onClick={() => session.closeArchDrawer()}
          aria-label="Close architecture drawer"
        >
          <SvgIcon paths={TOOL_ICONS.close} size={15} />
        </button>
      </div>

      <div
        className="flex items-center gap-2 rounded-xl border px-2.5 py-1.5"
        style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)' }}
      >
        <SvgIcon paths={TOOL_ICONS.search} size={15} className="shrink-0 opacity-60" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search Redis, Kafka, VPC..."
          className="w-full border-0 bg-transparent text-[13px] outline-none"
          style={{ color: 'var(--sb-ink)' }}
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
                    className={`sb-btn w-full justify-start gap-2.5 rounded-xl px-2 py-1.5 text-left ${
                      selected ? 'ring-2' : ''
                    }`}
                    style={
                      selected
                        ? {
                            background: 'var(--sb-blue-soft)',
                            borderColor: 'var(--sb-blue)',
                          }
                        : undefined
                    }
                  >
                    <span
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] text-white"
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
    </aside>
  );
}
