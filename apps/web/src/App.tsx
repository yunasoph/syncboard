import React, { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { CanvasInteractionController } from './canvas/interactionController';
import { ArchNodeDrawer } from './components/ArchNodeDrawer';
import { InlineTextEditor } from './components/InlineTextEditor';
import { SelectionInspector } from './components/SelectionInspector';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ToolRail } from './components/ToolRail';
import { TopStudioBar } from './components/TopStudioBar';
import { ViewportHud } from './components/ViewportHud';
import { BoardSession } from './session/boardSession';

export function App() {
  const session = useMemo(() => new BoardSession(), []);
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const controller = new CanvasInteractionController(canvas, session);
    return () => {
      controller.destroy();
    };
  }, [session]);

  useEffect(() => {
    session.mount();
    return () => {
      session.destroy();
    };
  }, [session]);

  return (
    <div className="relative h-dvh w-screen overflow-hidden select-none">
      <canvas
        ref={canvasRef}
        className="block h-full w-full touch-none"
        aria-label="SyncBoard infinite canvas"
      />

      <TopStudioBar session={session} snapshot={snapshot} />
      <ToolRail session={session} snapshot={snapshot} />
      <ArchNodeDrawer session={session} snapshot={snapshot} />
      <SelectionInspector session={session} snapshot={snapshot} />
      <ViewportHud session={session} snapshot={snapshot} />
      <InlineTextEditor session={session} snapshot={snapshot} />
      <ShortcutsModal open={snapshot.shortcutsOpen} session={session} />

      {/* Subtle mode hint chip when placing an architecture node */}
      {snapshot.activeTool === 'arch_node' && !snapshot.archDrawerOpen && (
        <div
          className="sb-panel sb-popover-enter fixed bottom-3 left-1/2 z-20 -translate-x-1/2 px-3.5 py-1.5 text-xs font-medium"
          style={{ color: 'var(--sb-ink)' }}
        >
          Click anywhere on the canvas to place <strong className="capitalize">{snapshot.activeArchKind.replace('_', ' ')}</strong> · <kbd className="sb-kbd ml-1">Esc</kbd> to cancel
        </div>
      )}
    </div>
  );
}
