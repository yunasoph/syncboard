import React from 'react';
import {
  FILL_COLORS,
  getArchProps,
  getArrowProps,
  getProp,
  STICKY_COLORS,
  STROKE_COLORS,
} from '../canvas/elementModels';
import { exportFrameAsPng, exportFrameAsSvg } from '../canvas/exportFrame';
import type { ConnectorRouting, StrokeStyle } from '../canvas/types';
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
      className="sb-panel sb-popover-enter fixed left-1/2 top-[78px] z-20 flex max-w-[calc(100vw-160px)] -translate-x-1/2 flex-wrap items-center gap-2 px-3 py-1.5"
      aria-label="Selection inspector"
    >
      <span
        className="text-[11.5px] font-semibold uppercase tracking-wide"
        style={{ color: 'var(--sb-mute)' }}
      >
        {single ? single.kind.replace('_', ' ') : `${selectedEls.length} selected`}
      </span>

      <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />

      {/* Sticky note swatches */}
      {isSticky && (
        <div className="flex items-center gap-1">
          {STICKY_COLORS.map((color) => {
            const active = getProp(single, 'noteColor', '#ffe58a') === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => session.updateSelectedProps({ noteColor: color })}
                className="h-6 w-6 cursor-pointer rounded-full border transition-transform hover:scale-110"
                style={{
                  background: color,
                  borderColor: active ? 'var(--sb-blue)' : 'rgba(0,0,0,0.16)',
                  boxShadow: active ? '0 0 0 2px var(--sb-blue-soft)' : undefined,
                }}
                aria-label={`Sticky color ${color}`}
              />
            );
          })}
        </div>
      )}

      {/* Stroke swatches for shapes, freehand, arrows */}
      {!isSticky && !isArch && (
        <div className="flex items-center gap-1">
          {STROKE_COLORS.slice(0, 6).map((color) => {
            const active = getProp<string>(single ?? selectedEls[0]!, 'stroke', '') === color;
            return (
              <button
                key={color}
                type="button"
                onClick={() => {
                  session.setDefaultColors(color, undefined);
                  session.updateSelectedProps({ stroke: color });
                }}
                className="h-5 w-5 cursor-pointer rounded-full border transition-transform hover:scale-110"
                style={{
                  background: color,
                  borderColor: active ? 'var(--sb-blue)' : 'rgba(0,0,0,0.15)',
                  boxShadow: active ? '0 0 0 2px var(--sb-blue-soft)' : undefined,
                }}
                aria-label={`Stroke color ${color}`}
              />
            );
          })}
        </div>
      )}

      {/* Fill swatches for geometric shapes */}
      {single && (single.kind === 'rect' || single.kind === 'ellipse' || single.kind === 'diamond') && (
        <>
          <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />
          <div className="flex items-center gap-1">
            {FILL_COLORS.slice(0, 5).map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => {
                  session.setDefaultColors(undefined, color);
                  session.updateSelectedProps({ fill: color });
                }}
                className="h-5 w-5 cursor-pointer rounded-md border transition-transform hover:scale-110"
                style={{
                  background:
                    color === 'transparent'
                      ? 'repeating-linear-gradient(45deg,#e2e8f0 0,#e2e8f0 3px,#fff 3px,#fff 6px)'
                      : color,
                  borderColor: 'var(--sb-line)',
                }}
                title={color === 'transparent' ? 'No fill' : `Fill ${color}`}
                aria-label={`Fill color ${color}`}
              />
            ))}
          </div>
        </>
      )}

      {/* Connector routing controls */}
      {isArrow && single && (() => {
        const props = getArrowProps(single);
        const routes: ConnectorRouting[] = ['straight', 'curved', 'elbow'];
        const styles: StrokeStyle[] = ['solid', 'dashed'];
        return (
          <>
            <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />
            <div className="flex items-center gap-0.5 rounded-lg p-0.5" style={{ background: 'var(--sb-surface-subtle)' }}>
              {routes.map((route) => (
                <button
                  key={route}
                  type="button"
                  onClick={() => session.updateSelectedProps({ routing: route })}
                  className={`sb-btn h-7 px-2 text-xs capitalize ${props.routing === route ? 'sb-btn-active' : ''}`}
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
              className={`sb-btn h-7 px-2 text-xs ${props.strokeStyle === styles[1] ? 'sb-btn-subtle' : ''}`}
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
              className={`sb-btn h-7 px-2 text-xs ${props.animated ? 'sb-btn-active' : ''}`}
            >
              Flow
            </button>
          </>
        );
      })()}

      {/* Architecture node inline tag/metric controls */}
      {isArch && single && (() => {
        const arch = getArchProps(single);
        return (
          <>
            <input
              value={arch.label}
              onChange={(e) => session.updateSelectedProps({ label: e.target.value }, `arch-lbl-${single.id}`)}
              placeholder="Node label"
              className="h-7 w-28 rounded-lg border px-2 text-xs outline-none"
              style={{
                background: 'var(--sb-surface-subtle)',
                borderColor: 'var(--sb-line)',
                color: 'var(--sb-ink)',
              }}
              aria-label="Node label"
            />
            <input
              value={arch.techTag}
              onChange={(e) => session.updateSelectedProps({ techTag: e.target.value }, `arch-tag-${single.id}`)}
              placeholder="Tech tag"
              className="h-7 w-24 rounded-lg border px-2 text-xs outline-none"
              style={{
                background: 'var(--sb-surface-subtle)',
                borderColor: 'var(--sb-line)',
                color: 'var(--sb-ink)',
              }}
              aria-label="Tech tag"
            />
            <input
              value={arch.metric}
              onChange={(e) => session.updateSelectedProps({ metric: e.target.value }, `arch-met-${single.id}`)}
              placeholder="Metric"
              className="font-mono-tab h-7 w-20 rounded-lg border px-2 text-xs outline-none"
              style={{
                background: 'var(--sb-surface-subtle)',
                borderColor: 'var(--sb-line)',
                color: 'var(--sb-ink)',
              }}
              aria-label="Metric badge"
            />
          </>
        );
      })()}

      {/* Frame export actions */}
      {isFrame && single && (
        <>
          <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />
          <button
            type="button"
            className="sb-btn sb-btn-subtle h-7 px-2.5 text-xs font-semibold"
            onClick={() => void exportFrameAsPng(single, session.store.getElements())}
          >
            <SvgIcon paths={TOOL_ICONS.download} size={14} />
            PNG
          </button>
          <button
            type="button"
            className="sb-btn sb-btn-subtle h-7 px-2.5 text-xs font-semibold"
            onClick={() => exportFrameAsSvg(single, session.store.getElements())}
          >
            <SvgIcon paths={TOOL_ICONS.download} size={14} />
            SVG
          </button>
        </>
      )}

      <span className="h-5 w-px" style={{ background: 'var(--sb-line)' }} />

      {/* Z-order, duplicate, delete */}
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          className="sb-btn h-7 w-7"
          onClick={() => session.bringSelectionToFront()}
          title="Bring to front (])"
          aria-label="Bring to front"
        >
          <SvgIcon paths={TOOL_ICONS.front} size={15} />
        </button>
        <button
          type="button"
          className="sb-btn h-7 w-7"
          onClick={() => session.sendSelectionToBack()}
          title="Send to back ([)"
          aria-label="Send to back"
        >
          <SvgIcon paths={TOOL_ICONS.back} size={15} />
        </button>
        <button
          type="button"
          className="sb-btn h-7 w-7"
          onClick={() => session.duplicateSelection()}
          title="Duplicate (Ctrl+D)"
          aria-label="Duplicate"
        >
          <SvgIcon paths={TOOL_ICONS.copy} size={15} />
        </button>
        <button
          type="button"
          className="sb-btn h-7 w-7"
          style={{ color: 'var(--sb-coral)' }}
          onClick={() => session.deleteSelection()}
          title="Delete (Backspace)"
          aria-label="Delete"
        >
          <SvgIcon paths={TOOL_ICONS.trash} size={15} />
        </button>
      </div>
    </div>
  );
}
