import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { HttpAiDiagramAdapter } from '../ai/httpAiDiagramAdapter';
import { getProp, getRect } from '../canvas/elementModels';
import { CanvasInteractionController } from '../canvas/interactionController';
import type {
  BoardRole,
  BoardVisibility,
  JoinRequest,
  Participant,
  RoomChatMessage,
  RoomSummary,
  ViewportPin,
} from '../ports/appPorts';
import { resolveApiUrl } from '../config/endpoints';
import { LiveKitRtcAdapter } from '../rtc/livekitRtcAdapter';
import { BoardSession } from '../session/boardSession';
import { WsIndexedDbChatAdapter } from '../sync/wsIndexedDbChatAdapter';
import { WsIndexedDbSyncAdapter } from '../sync/wsIndexedDbSyncAdapter';
import { ArchNodeDrawer } from './ArchNodeDrawer';
import { ChaosWorkspace } from './ChaosWorkspace';
import { FloatingCallDock } from './FloatingCallDock';
import { FloatingToolbar } from './FloatingToolbar';
import { InlineTextEditor } from './InlineTextEditor';
import { RoomHeader } from './RoomHeader';
import { RoomModals, type ActiveModal } from './RoomModals';
import { RoomSidePanel, type SidePanelTab } from './RoomSidePanel';
import { ScreenShareStage } from './ScreenShareStage';
import { SelectionInspector } from './SelectionInspector';
import { ShortcutsModal } from './ShortcutsModal';
import { TimeTravelBar } from './TimeTravelBar';
import { ViewportHud } from './ViewportHud';

interface RoomWorkspaceProps {
  room: RoomSummary;
  userName: string;
  getToken: () => string | null;
  onRenameRoom: (code: string, title: string) => void;
  onCopyCode: (code: string) => void;
  onToast: (msg: string) => void;
  onLeave: () => void;
}

export function RoomWorkspace({
  room,
  userName,
  getToken,
  onRenameRoom,
  onCopyCode,
  onToast,
  onLeave,
}: RoomWorkspaceProps) {
  const [remoteRole, setRemoteRole] = useState<BoardRole>('EDITOR');
  const [remoteVisibility, setRemoteVisibility] = useState<BoardVisibility>('PUBLIC_EDIT');
  const [livePeers, setLivePeers] = useState<Participant[]>([]);
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  const aiPort = useMemo(
    () => new HttpAiDiagramAdapter(() => getTokenRef.current()),
    [],
  );

  const session = useMemo(() => {
    let created: BoardSession | null = null;
    const syncAdapter = new WsIndexedDbSyncAdapter({
      roomCode: room.code,
      title: room.title,
      starter: room.starter,
      getToken,
      onRemoteMeta: (meta) => {
        if (meta.role) setRemoteRole(meta.role);
        if (meta.visibility) setRemoteVisibility(meta.visibility);
        if (meta.title && created) created.setTitle(meta.title);
      },
      onErrorToast: (msg) => onToast(msg),
    });
    created = new BoardSession({
      syncPort: syncAdapter,
      roomCode: room.code,
      title: room.title,
      starter: room.starter,
      onToast,
    });
    return created;
  }, [room.code, room.starter, room.title]);

  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardRef = useRef<HTMLDivElement | null>(null);

  const chatAdapter = useMemo(
    () =>
      new WsIndexedDbChatAdapter({
        roomCode: room.code,
        syncPort: session.syncPort,
        getToken: () => getTokenRef.current(),
      }),
    [room.code, session],
  );
  const [chatSnap, setChatSnap] = useState(() => chatAdapter.getSnapshot());

  useEffect(() => {
    setChatSnap(chatAdapter.getSnapshot());
    const unsub = chatAdapter.subscribe(setChatSnap);
    chatAdapter.start();
    return () => {
      unsub();
      chatAdapter.stop();
    };
  }, [chatAdapter]);

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const rtcAdapter = useMemo(
    () =>
      new LiveKitRtcAdapter({
        roomCode: room.code,
        displayName: userName.split(' ')[0] || 'Guest',
        syncPort: session.syncPort,
        getToken: () => getTokenRef.current(),
        onToast: (msg) => onToastRef.current(msg),
      }),
    [room.code, session, userName],
  );
  const [rtcSnap, setRtcSnap] = useState(() => rtcAdapter.getSnapshot());

  useEffect(() => {
    setRtcSnap(rtcAdapter.getSnapshot());
    const unsub = rtcAdapter.subscribe(setRtcSnap);
    rtcAdapter.start();
    return () => {
      unsub();
      rtcAdapter.stop();
    };
  }, [rtcAdapter]);

  useEffect(() => {
    const unsub = session.syncPort.subscribePeers((peers) => {
      const seen = new Set<string>();
      const unique: Participant[] = [];
      for (const p of peers) {
        const key = p.userId ?? p.peerId;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push({
          id: p.peerId,
          name: p.displayName,
          isHost: false,
        });
      }
      setLivePeers(unique);
    });
    return unsub;
  }, [session]);

  // Enforce server-granted VIEWER role locally as well (server also rejects OP_BATCH)
  useEffect(() => {
    if (remoteRole === 'VIEWER' && !session.getSnapshot().locked) {
      session.toggleLocked();
    }
  }, [remoteRole, session]);

  const [panelOpen, setPanelOpen] = useState(true);
  const [chaosOpen, setChaosOpen] = useState(false);
  const [sideTab, setSideTab] = useState<SidePanelTab>('video');
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  const [participants, setParticipants] = useState<Participant[]>([
    { id: 'self', name: `${userName.split(' ')[0] ?? 'You'} (host)`, isHost: true },
    { id: 'priya', name: 'Priya', isTalking: true },
    { id: 'arjun', name: 'Arjun' },
  ]);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([
    { id: 'req-rahul', name: 'Rahul' },
  ]);

  useEffect(() => {
    session.setToastHandler(onToast);
  }, [session, onToast]);

  useEffect(() => {
    session.mount();
    return () => {
      session.destroy();
    };
  }, [session]);

  useEffect(() => {
    if (chaosOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const controller = new CanvasInteractionController(canvas, session);
    return () => {
      controller.destroy();
    };
  }, [session, chaosOpen]);

  const pinPreviewLabel = useMemo(() => {
    if (snapshot.selectedIds.length === 1) {
      const el = session.store.getElement(snapshot.selectedIds[0]!);
      if (el && !el.deleted.value) {
        const label =
          String(getProp(el, 'label', '') || getProp(el, 'text', '') || '').trim();
        const short = label ? label.slice(0, 28) : el.kind.replace('_', ' ');
        return `Pin: ${short}`;
      }
    }
    return `Pin: Current view (${Math.round(snapshot.zoom * 100)}%)`;
  }, [session, snapshot.selectedIds, snapshot.zoom]);

  const handleSendMessage = (recipient: string, text: string, attachPin: boolean) => {
    let pin: ViewportPin | null = null;
    if (attachPin && boardRef.current) {
      const cam = session.getCamera();
      if (snapshot.selectedIds.length === 1) {
        const el = session.store.getElement(snapshot.selectedIds[0]!);
        if (el && !el.deleted.value && el.kind !== 'arrow' && el.kind !== 'freehand') {
          const rect = getRect(el);
          const rawLabel =
            String(getProp(el, 'label', '') || getProp(el, 'text', '') || '').trim();
          pin = {
            elementId: el.id,
            label: `Pin: ${(rawLabel || el.kind).slice(0, 28)}`,
            x: Math.round(rect.x + rect.width / 2),
            y: Math.round(rect.y + rect.height / 2),
            zoom: Math.max(1.15, Math.min(2, cam.zoom)),
          };
        }
      }
      if (!pin) {
        const w = boardRef.current.clientWidth;
        const h = boardRef.current.clientHeight;
        pin = {
          elementId: null,
          label: `Pin: View (${Math.round(cam.zoom * 100)}%)`,
          x: Math.round((w / 2 - cam.offsetX) / cam.zoom),
          y: Math.round((h / 2 - cam.offsetY) / cam.zoom),
          zoom: cam.zoom,
        };
      }
    }

    const senderName = userName.split(' ')[0] || 'Guest';
    chatAdapter.sendMessage({
      senderName,
      recipient,
      text,
      pin,
    });
  };

  const handleJumpToPin = (msg: RoomChatMessage) => {
    if (!msg.pin || !boardRef.current) return;
    session.flyToViewportPin(
      msg.pin,
      boardRef.current.clientWidth,
      boardRef.current.clientHeight,
    );
    onToast(`Jumped to ${msg.pin.label}`);
  };

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveModal((prev) => (prev === 'ai' ? null : 'ai'));
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  const handleChangeVisibility = async (next: BoardVisibility) => {
    try {
      const token = getTokenRef.current();
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const res = await fetch(resolveApiUrl(`/boards/${encodeURIComponent(room.code)}`), {
        method: 'PATCH',
        headers,
        credentials: 'include',
        body: JSON.stringify({ visibility: next }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string };
        onToast(err.message ?? 'Could not update board visibility');
        return;
      }
      setRemoteVisibility(next);
      onToast(`Visibility updated to ${next.replace('_', ' ')}`);
    } catch {
      onToast('Offline — could not update visibility');
    }
  };

  const combinedParticipants = useMemo<Participant[]>(() => {
    if (livePeers.length === 0) return participants;
    return [participants[0]!, ...livePeers];
  }, [livePeers, participants]);

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden">
      <RoomHeader
        session={session}
        snapshot={snapshot}
        panelOpen={panelOpen}
        chaosOpen={chaosOpen}
        onToggleChaos={() => {
          if (!chaosOpen && snapshot.timeTravel.active) {
            session.exitTimeTravel();
          }
          setChaosOpen((v) => !v);
        }}
        onToggleHistory={() => {
          if (chaosOpen) setChaosOpen(false);
          if (snapshot.timeTravel.active) {
            session.exitTimeTravel();
          } else {
            void session.enterTimeTravel();
          }
        }}
        onTogglePanel={() => setPanelOpen((v) => !v)}
        onOpenTemplates={() => setActiveModal('templates')}
        onOpenAi={() => setActiveModal('ai')}
        onOpenExport={() => setActiveModal('export')}
        onOpenShare={() => setActiveModal('share')}
        onRenameRoom={(title) => onRenameRoom(snapshot.roomCode, title)}
        onLeave={onLeave}
      />

      {chaosOpen ? (
        <ChaosWorkspace
          initialElements={session.store.getSnapshot()}
          onApplyMerged={(elements) => {
            session.store.loadSnapshot(elements, { clearHistory: false });
            session.syncPort.publishLocalOps(session.store.getOpLog().slice(-100));
            onToast('Applied converged Chaos Mode state to live board');
          }}
          onExit={() => setChaosOpen(false)}
          onToast={onToast}
        />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Board area */}
        <div
          ref={boardRef}
          className="relative min-h-[55%] min-w-0 flex-1 overflow-hidden select-none"
          style={{ background: 'var(--sb-board-bg)' }}
        >
          <canvas
            ref={canvasRef}
            className="block h-full w-full touch-none"
            aria-label="SyncBoard whiteboard"
          />

          <FloatingToolbar session={session} snapshot={snapshot} />
          <ArchNodeDrawer session={session} snapshot={snapshot} />
          {!snapshot.timeTravel.active && (
            <SelectionInspector session={session} snapshot={snapshot} />
          )}
          <TimeTravelBar session={session} snapshot={snapshot} />
          <ViewportHud session={session} snapshot={snapshot} />
          <ScreenShareStage
            rtc={rtcSnap}
            onToggleCollapse={() => rtcAdapter.setStageCollapsed(!rtcSnap.stageCollapsed)}
            onOpenTheater={() => setActiveModal('theater')}
            onStopSharing={() => void rtcAdapter.toggleScreenShare()}
          />
          <FloatingCallDock
            rtc={rtcSnap}
            visible={rtcSnap.layoutMode === 'floating' || !panelOpen || sideTab !== 'video'}
            onToggleMic={() => void rtcAdapter.toggleMic()}
            onToggleCam={() => void rtcAdapter.toggleCam()}
            onToggleHand={() => rtcAdapter.toggleHandRaise()}
            onDockToGrid={() => {
              rtcAdapter.setLayoutMode('grid');
              setPanelOpen(true);
              setSideTab('video');
            }}
            onLeaveCall={() => void rtcAdapter.leaveCall()}
          />

          {snapshot.activeTool === 'arch_node' && !snapshot.archDrawerOpen && (
            <div
              className="sb-float sb-popover-enter absolute bottom-3 left-1/2 z-20 -translate-x-1/2 px-3 py-1 text-[12px] font-medium"
            >
              Click the board to place <strong className="capitalize">{snapshot.activeArchKind.replace('_', ' ')}</strong> · <kbd className="sb-kbd ml-1">Esc</kbd>
            </div>
          )}
        </div>

        {/* Collapsible right panel */}
        {panelOpen && (
          <RoomSidePanel
            tab={sideTab}
            onTabChange={setSideTab}
            participants={combinedParticipants}
            joinRequests={joinRequests}
            messages={chatSnap.messages}
            hasOlderMessages={chatSnap.hasMore}
            loadingMessages={chatSnap.loading}
            pendingChatCount={chatSnap.pendingCount}
            pinPreviewLabel={pinPreviewLabel}
            onLoadOlderMessages={() => void chatAdapter.loadOlderHistory()}
            onAcceptRequest={(req) => {
              setJoinRequests((prev) => prev.filter((r) => r.id !== req.id));
              setParticipants((prev) => [...prev, { id: req.id, name: req.name }]);
              onToast(`${req.name} joined the room`);
            }}
            onRejectRequest={(id) => {
              setJoinRequests((prev) => prev.filter((r) => r.id !== id));
              onToast('Join request declined');
            }}
            onRemoveParticipant={(id) => {
              setParticipants((prev) => prev.filter((p) => p.id !== id));
              onToast('Participant removed');
            }}
            onSendMessage={handleSendMessage}
            onDeleteMessage={(id) => chatAdapter.deleteMessage(id)}
            onJumpToPin={handleJumpToPin}
            rtc={rtcSnap}
            onJoinCall={() => void rtcAdapter.joinCall()}
            onLeaveCall={() => void rtcAdapter.leaveCall()}
            onToggleMic={() => void rtcAdapter.toggleMic()}
            onToggleCam={() => void rtcAdapter.toggleCam()}
            onToggleShare={() => void rtcAdapter.toggleScreenShare()}
            onToggleHand={() => rtcAdapter.toggleHandRaise()}
            onVideoLayoutChange={(mode) => rtcAdapter.setLayoutMode(mode)}
            onOpenDevices={() => setActiveModal('devices')}
            onOpenTheater={() => setActiveModal('theater')}
          />
        )}
      </div>
      )}

      <InlineTextEditor session={session} snapshot={snapshot} />
      <ShortcutsModal open={snapshot.shortcutsOpen} session={session} />
      <RoomModals
        activeModal={activeModal}
        onClose={() => setActiveModal(null)}
        session={session}
        aiPort={aiPort}
        rtc={rtcSnap}
        boardRole={remoteRole}
        boardVisibility={remoteVisibility}
        onChangeVisibility={handleChangeVisibility}
        onCopyCode={onCopyCode}
        onRefreshDevices={() => void rtcAdapter.refreshDevices()}
        onSelectDevice={(kind, deviceId) => void rtcAdapter.selectDevice(kind, deviceId)}
        onToast={onToast}
      />
    </div>
  );
}
