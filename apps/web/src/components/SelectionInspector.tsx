import React from 'react';
import {
  getArchProps,
  getArrowProps,
  getProp,
  STICKY_COLORS,
} from '../canvas/elementModels';
import { exportFrameAsPng, exportFrameAsSvg } from '../canvas/exportFrame';
import type { ConnectorRouting } from '../canvas/types';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface SelectionInspectorProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function SelectionInspector({ session, snapshot }: SelectionInspectorProps) {
  if (snapshot.selectedIds.length === 0) return null;

  const selectedEls = snapshot.selectedIds
    .map((id) => session.store.getElement(id))
    .filter((el) => el !== undefined && !el.deleted.value);

  if (selectedEls.length === 0) return null;

  const single = selectedEls.length === 1 ? selectedEls[0]! : null;
  const isArrow = single?.kind === 'arrow';
  const isSticky = single?.kind === 'sticky';
  const isArch = single?.kind === 'arch_node';
  const isFrame = single?.kind === 'frame';

  return (
    <div
      className="sb-float sb-popover-enter absolute bottom-3 left-3 z-20 flex max-w-[calc(100%-220px)] flex-wrap items-center gap-1.5 px-2.5 py-1.5"
      aria-label="Selection inspector"
    >
      <span
        className="text-[11px] font-semibold uppercase tracking-wide"
        style={{ color: 'var(--sb-mute)' }}
      >
        {single ? single.kind.replace('_', ' ') : `${selectedEls.length} selected`}
      </span>

      <span className="h-4 w-px" style={{ background: 'var(--sb-line)' }} />

      {isSticky && (
        <div className="flex items-center gap-1">
          {STICKY_COLORS.map((color) => {
            const active = getProp<string>(single, 'noteColor', '#ffe45c') === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => session.updateSelectedProps({ noteColor: color })}
                className="h-5 w-5 cursor-pointer rounded-full border p-0 transition-transform hover:scale-110"
                style={{
                  background: color,
                  borderColor: active ? 'var(--sb-blue)' : 'rgba(0,0,0,0.18)',
                }}
                aria-label={`Sticky color ${color}`}
              />
            );
          })}
        </div>
      )}

      {isArrow && single && (() => {
        const props = getArrowProps(single);
        const routes: ConnectorRouting[] = ['straight', 'curved', 'elbow'];
        return (
          <>
            <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: 'var(--sb-surface-subtle)' }}>
              {routes.map((route) => (
                <button
                  key={route}
                  type="button"
                  onClick={() => session.updateSelectedProps({ routing: route })}
                  className={`sb-btn sb-btn-ghost h-6 px-2 text-[11.5px] capitalize ${props.routing === route ? 'sb-btn-active' : ''}`}
                >
                  {route}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                session.updateSelectedProps({
                  strokeStyle: props.strokeStyle === 'dashed' ? 'solid' : 'dashed',
                })
              }
              className="sb-btn h-6 px-2 text-[11.5px]"
            >
              {props.strokeStyle === 'dashed' ? 'Dashed' : 'Solid'}
            </button>
            <button
              type="button"
              onClick={() =>
                session.updateSelectedProps({
                  animated: !props.animated,
                  strokeStyle: !props.animated ? 'dashed' : props.strokeStyle,
                })
              }
              className={`sb-btn h-6 px-2 text-[11.5px] ${props.animated ? 'sb-btn-active' : ''}`}
            >
              Flow
            </button>
          </>
        );
      })()}

      {isArch && single && (() => {
        const arch = getArchProps(single);
        return (
          <>
            <input
              value={arch.label}
              onChange={(e) => session.updateSelectedProps({ label: e.target.value }, `arch-lbl-${single.id}`)}
              placeholder="Label"
              className="sb-input h-7 w-32 px-2 py-0 text-[12px]"
              aria-label="Node label"
            />
            <input
              value={arch.techTag}
              onChange={(e) => session.updateSelectedProps({ techTag: e.target.value }, `arch-tag-${single.id}`)}
              placeholder="Tech tag"
              className="sb-input h-7 w-28 px-2 py-0 text-[12px]"
              aria-label="Tech tag"
            />
            <input
              value={arch.metric}
              onChange={(e) => session.updateSelectedProps({ metric: e.target.value }, `arch-met-${single.id}`)}
              placeholder="Metric"
              className="sb-input font-mono-tab h-7 w-24 px-2 py-0 text-[12px]"
              aria-label="Metric badge"
            />
          </>
        );
      })()}

      {isFrame && single && (
        <>
          <button
            type="button"
            className="sb-btn h-6 px-2 text-[11.5px]"
            onClick={() => void exportFrameAsPng(single, session.store.getElements())}
          >
            <SvgIcon paths={TOOL_ICONS.download} size={13} />
            PNG
          </button>
          <button
            type="button"
            className="sb-btn h-6 px-2 text-[11.5px]"
            onClick={() => exportFrameAsSvg(single, session.store.getElements())}
          >
            <SvgIcon paths={TOOL_ICONS.download} size={13} />
            SVG
          </button>
        </>
      )}

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          onClick={() => session.bringSelectionToFront()}
          title="Bring to front (])"
          aria-label="Bring to front"
        >
          <SvgIcon paths={TOOL_ICONS.front} size={14} />
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          onClick={() => session.sendSelectionToBack()}
          title="Send to back ([)"
          aria-label="Send to back"
        >
          <SvgIcon paths={TOOL_ICONS.back} size={14} />
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          onClick={() => session.duplicateSelection()}
          title="Duplicate (Ctrl+D)"
          aria-label="Duplicate"
        >
          <SvgIcon paths={TOOL_ICONS.copy} size={14} />
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost sb-btn-danger h-7 w-7 p-0"
          onClick={() => session.deleteSelection()}
          title="Delete (Backspace)"
          aria-label="Delete"
        >
          <SvgIcon paths={TOOL_ICONS.trash} size={14} />
        </button>
      </div>
    </div>
  );
}
