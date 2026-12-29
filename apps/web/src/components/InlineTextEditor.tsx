import React, { useEffect, useRef, useState } from 'react';
import { worldToScreen } from '../canvas/camera';
import { resolveConnector } from '../canvas/connectors';
import { getRect } from '../canvas/elementModels';
import type { BoardSession, BoardSessionSnapshot } from '../session/boardSession';

interface InlineTextEditorProps {
  session: BoardSession;
  snapshot: BoardSessionSnapshot;
}

export function InlineTextEditor({ session, snapshot }: InlineTextEditorProps) {
  const edit = snapshot.activeTextEdit;
  const [value, setValue] = useState(edit?.initialValue ?? '');
  const cancelledRef = useRef(false);
  const committedRef = useRef(false);

  useEffect(() => {
    setValue(edit?.initialValue ?? '');
    cancelledRef.current = false;
    committedRef.current = false;
  }, [edit?.elementId, edit?.field, edit?.initialValue]);

  if (!edit) return null;

  const el = session.store.getElement(edit.elementId);
  if (!el || el.deleted.value) return null;

  const cam = session.getCamera();
  let left = 0;
  let top = 0;
  let width = 180;
  let height = 40;

  if (el.kind === 'arrow') {
    const byId = new Map(session.store.getElements().map((e) => [e.id, e]));
    const routed = resolveConnector(el, byId);
    const p = worldToScreen(routed.midpoint.x, routed.midpoint.y, cam);
    width = 160;
    height = 34;
    left = p.x - width / 2;
    top = p.y - height / 2;
  } else {
    const r = getRect(el);
    const p = worldToScreen(r.x, r.y, cam);
    left = p.x;
    top = el.kind === 'frame' ? p.y - 30 : p.y;
    width = Math.max(120, r.width * cam.zoom);
    height = el.kind === 'frame' ? 32 : Math.max(38, r.height * cam.zoom);
  }

  const commit = () => {
    if (cancelledRef.current || committedRef.current) return;
    committedRef.current = true;
    session.store.updateElementProps(edit.elementId, { [edit.field]: value });
    session.setActiveTextEdit(null);
  };

  return (
    <textarea
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          cancelledRef.current = true;
          session.setActiveTextEdit(null);
        } else if (
          e.key === 'Enter' &&
          ((e.ctrlKey || e.metaKey) || (!e.shiftKey && el.kind !== 'sticky'))
        ) {
          e.preventDefault();
          commit();
        }
      }}
      placeholder={edit.field === 'label' ? 'Label...' : 'Type note...'}
      className="fixed z-40 resize-none rounded-xl border-2 p-2.5 text-sm font-medium outline-none"
      style={{
        left,
        top,
        width,
        height,
        background: el.kind === 'sticky' ? '#fff4bd' : 'var(--sb-surface-solid)',
        borderColor: 'var(--sb-blue)',
        color: el.kind === 'sticky' ? '#2d2608' : 'var(--sb-ink)',
        boxShadow: 'var(--sb-shadow)',
      }}
    />
  );
}
