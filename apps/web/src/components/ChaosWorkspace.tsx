import type { CRDTElement } from '@syncboard/crdt';
import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { STROKE_COLORS } from '../canvas/elementModels';
import { CanvasInteractionController } from '../canvas/interactionController';
import type { ToolId } from '../canvas/types';
import { BoardSession } from '../session/boardSession';
import { SimulatedChaosBridge, type ChaosNetworkMode } from '../sync/simulatedChaosBridge';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface ChaosWorkspaceProps {
  initialElements: readonly CRDTElement[];
  onApplyMerged: (elements: CRDTElement[]) => void;
  onExit: () => void;
  onToast: (msg: string) => void;
}

const NETWORK_MODES: ReadonlyArray<{ id: ChaosNetworkMode; label: string }> = [
  { id: 'online', label: 'Online' },
  { id: 'disconnected', label: 'Disconnect' },
  { id: 'latency_500ms', label: '500ms Lag' },
  { id: 'packet_reorder', label: 'Reorder' },
];

const MINI_TOOLS: ReadonlyArray<{ id: ToolId; label: string }> = [
  { id: 'select', label: 'Select' },
  { id: 'pan', label: 'Pan' },
  { id: 'pen', label: 'Pen' },
  { id: 'rect', label: 'Rect' },
  { id: 'star', label: 'Star' },
  { id: 'sticky', label: 'Sticky' },
  { id: 'arrow', label: 'Connector' },
];

interface ChaosPaneProps {
  paneId: 'A' | 'B';
  title: string;
  session: BoardSession;
  mode: ChaosNetworkMode;
  converged: boolean;
  onModeChange: (mode: ChaosNetworkMode) => void;
}

function ChaosPane({ paneId, title, session, mode, converged, onModeChange }: ChaosPaneProps) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const controller = new CanvasInteractionController(canvas, session);
    return () => controller.destroy();
  }, [session]);

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border-2"
      style={{
        background: 'var(--sb-board-bg)',
        borderColor: converged ? 'var(--sb-green)' : 'var(--sb-amber)',
      }}
      data-chaos-pane={paneId}
    >
      {/* Pane header */}
      <div
        className="flex flex-wrap items-center gap-1.5 border-b px-2.5 py-2"
        style={{ background: 'var(--sb-surface)', borderColor: 'var(--sb-line)' }}
      >
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ background: paneId === 'A' ? '#4438d6' : '#c9324a' }}
        />
        <b className="mr-1 text-[13px]">{title}</b>

        <div
          className="flex items-center gap-0.5 rounded-lg p-0.5"
          style={{ background: 'var(--sb-surface-subtle)' }}
        >
          {NETWORK_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onModeChange(m.id)}
              className={`sb-btn sb-btn-ghost h-6 px-1.5 text-[11px] font-semibold ${
                mode === m.id ? (m.id === 'disconnected' ? 'sb-btn-danger' : 'sb-btn-active') : ''
              }`}
              style={
                mode === m.id && m.id === 'disconnected'
                  ? { background: 'rgba(201, 50, 74, 0.14)', borderColor: 'var(--sb-red)' }
                  : undefined
              }
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        <span
          className="font-mono-tab rounded-full px-2 py-0.5 text-[11px] font-semibold"
          style={{
            background: snapshot.syncStatus.pendingOps > 0 ? 'rgba(217, 119, 6, 0.14)' : 'var(--sb-surface-subtle)',
            color: snapshot.syncStatus.pendingOps > 0 ? 'var(--sb-amber)' : 'var(--sb-mute)',
          }}
        >
          {snapshot.syncStatus.pendingOps} unsynced
        </span>

        <span
          className="font-mono-tab rounded-full border px-2 py-0.5 text-[11.5px] font-bold"
          data-chaos-hash={paneId}
          style={{
            background: converged ? 'rgba(47, 191, 113, 0.14)' : 'rgba(217, 119, 6, 0.14)',
            borderColor: converged ? 'var(--sb-green)' : 'var(--sb-amber)',
            color: converged ? '#167d46' : '#a15c00',
          }}
        >
          #{snapshot.shortHash}
        </span>
      </div>

      {/* Compact per-pane toolbar */}
      <div
        className="flex flex-wrap items-center gap-1 border-b px-2 py-1"
        style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)' }}
      >
        {MINI_TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`sb-btn sb-btn-ghost h-7 w-7 p-0 ${snapshot.activeTool === t.id ? 'sb-btn-active' : ''}`}
            onClick={() => session.setTool(t.id)}
            title={`${title}: ${t.label}`}
            aria-label={`${title} ${t.label}`}
          >
            <SvgIcon paths={TOOL_ICONS[t.id]} size={14} />
          </button>
        ))}

        <span className="mx-0.5 h-4 w-px" style={{ background: 'var(--sb-line)' }} />

        {STROKE_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            onClick={() => session.setStrokeColor(color)}
            title={`${title}: Color ${color}`}
            aria-label={`${title} color ${color}`}
            className="h-4 w-4 cursor-pointer rounded-full border-0 p-0"
            style={{
              background: color,
              outline: snapshot.strokeColor === color ? '2px solid var(--sb-blue)' : '1px solid rgba(0,0,0,0.14)',
              outlineOffset: snapshot.strokeColor === color ? 1.5 : 0,
            }}
          />
        ))}

        <span className="mx-0.5 h-4 w-px" style={{ background: 'var(--sb-line)' }} />

        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          disabled={!snapshot.canUndo}
          onClick={() => session.undo()}
          title={`${title}: Undo`}
          aria-label={`${title} undo`}
        >
          <SvgIcon paths={TOOL_ICONS.undo} size={14} />
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost h-7 w-7 p-0"
          disabled={!snapshot.canRedo}
          onClick={() => session.redo()}
          title={`${title}: Redo`}
          aria-label={`${title} redo`}
        >
          <SvgIcon paths={TOOL_ICONS.redo} size={14} />
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-ghost sb-btn-danger h-7 w-7 p-0"
          disabled={snapshot.selectedIds.length === 0}
          onClick={() => session.deleteSelection()}
          title={`${title}: Delete selected`}
          aria-label={`${title} delete selected`}
        >
          <SvgIcon paths={TOOL_ICONS.trash} size={14} />
        </button>
      </div>

      {/* Live interactive canvas */}
      <div className="relative min-h-[260px] flex-1 overflow-hidden">
        <canvas
          ref={canvasRef}
          className="block h-full w-full touch-none"
          aria-label={`${title} chaos canvas`}
        />
      </div>
    </div>
  );
}

export function ChaosWorkspace({
  initialElements,
  onApplyMerged,
  onExit,
  onToast,
}: ChaosWorkspaceProps) {
  const { bridge, sessionA, sessionB } = useMemo(() => {
    const b = new SimulatedChaosBridge(initialElements);
    const sA = new BoardSession({ syncPort: b.peerA, roomCode: 'CHAOS-A', title: 'Peer A', starter: 'blank', onToast });
    const sB = new BoardSession({ syncPort: b.peerB, roomCode: 'CHAOS-B', title: 'Peer B', starter: 'blank', onToast });
    sA.store.loadSnapshot(b.initialSnapshot, { clearHistory: true });
    sB.store.loadSnapshot(b.initialSnapshot, { clearHistory: true });
    return { bridge: b, sessionA: sA, sessionB: sB };
  }, []);

  const [modeA, setModeA] = useState<ChaosNetworkMode>('online');
  const [modeB, setModeB] = useState<ChaosNetworkMode>('online');

  const snapA = useSyncExternalStore(sessionA.subscribe, sessionA.getSnapshot);
  const snapB = useSyncExternalStore(sessionB.subscribe, sessionB.getSnapshot);

  useEffect(() => {
    sessionA.mount();
    sessionB.mount();
    return () => {
      sessionA.destroy();
      sessionB.destroy();
      bridge.dispose();
    };
  }, [bridge, sessionA, sessionB]);

  const converged = snapA.boardHash === snapB.boardHash;
  const anyDisconnected = modeA === 'disconnected' || modeB === 'disconnected';

  const handleSetMode = (id: 'A' | 'B', next: ChaosNetworkMode) => {
    bridge.setPeerMode(id, next);
    if (id === 'A') setModeA(next);
    else setModeB(next);
  };

  const handleReconnectAll = () => {
    bridge.healAll();
    setModeA('online');
    setModeB('online');
    onToast('Reconnected both peers — CRDT hashes converged');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-2.5" style={{ background: 'var(--sb-paper)' }}>
      {/* Top Chaos control bar */}
      <div className="sb-float flex flex-wrap items-center gap-2 px-3 py-2">
        <b className="text-[14px]">Split-Screen Offline Chaos Mode</b>
        <span
          className="font-mono-tab rounded-full border px-2.5 py-0.5 text-[12px] font-bold"
          data-chaos-status={converged ? 'converged' : 'diverged'}
          style={{
            background: converged ? 'rgba(47, 191, 113, 0.14)' : 'rgba(217, 119, 6, 0.14)',
            borderColor: converged ? 'var(--sb-green)' : 'var(--sb-amber)',
            color: converged ? '#167d46' : '#a15c00',
          }}
        >
          {converged
            ? `Converged · #${snapA.shortHash}`
            : `Diverged · A #${snapA.shortHash} ≠ B #${snapB.shortHash}`}
        </span>

        <div className="flex-1" />

        {anyDisconnected ? (
          <button
            type="button"
            className="sb-btn sb-btn-primary px-3 py-1 text-[12.5px] font-semibold"
            onClick={handleReconnectAll}
          >
            Reconnect all
          </button>
        ) : (
          <button
            type="button"
            className="sb-btn px-3 py-1 text-[12.5px] font-semibold"
            onClick={() => {
              handleSetMode('B', 'disconnected');
              onToast('Peer B disconnected — edit both panes, then click Reconnect all');
            }}
          >
            Disconnect Peer B
          </button>
        )}

        <button
          type="button"
          className="sb-btn px-3 py-1 text-[12.5px] font-semibold"
          disabled={!converged}
          onClick={() => {
            onApplyMerged(sessionA.store.getSnapshot());
            onExit();
          }}
          title="Commit the converged Chaos Mode state back to the live board"
        >
          Apply to live board
        </button>

        <button
          type="button"
          className="sb-btn px-3 py-1 text-[12.5px] font-semibold"
          onClick={onExit}
        >
          Exit Chaos
        </button>
      </div>

      {/* Dual interactive panes */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-2">
        <ChaosPane
          paneId="A"
          title="Pane A · Peer A"
          session={sessionA}
          mode={modeA}
          converged={converged}
          onModeChange={(m) => handleSetMode('A', m)}
        />
        <ChaosPane
          paneId="B"
          title="Pane B · Peer B"
          session={sessionB}
          mode={modeB}
          converged={converged}
          onModeChange={(m) => handleSetMode('B', m)}
        />
      </div>
    </div>
  );
}
