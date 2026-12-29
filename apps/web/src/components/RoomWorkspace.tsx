import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CanvasInteractionController } from '../canvas/interactionController';
import type {
  BoardRole,
  JoinRequest,
  Participant,
  RoomChatMessage,
  RoomSummary,
} from '../ports/appPorts';
import { BoardSession } from '../session/boardSession';
import { WsIndexedDbSyncAdapter } from '../sync/wsIndexedDbSyncAdapter';
import { ArchNodeDrawer } from './ArchNodeDrawer';
import { ChaosWorkspace } from './ChaosWorkspace';
import { FloatingToolbar } from './FloatingToolbar';
import { InlineTextEditor } from './InlineTextEditor';
import { RoomHeader } from './RoomHeader';
import { RoomModals, type ActiveModal } from './RoomModals';
import { RoomSidePanel, type SidePanelTab, type VideoLayoutMode } from './RoomSidePanel';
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
  const [livePeers, setLivePeers] = useState<Participant[]>([]);

  const session = useMemo(() => {
    let created: BoardSession | null = null;
    const syncAdapter = new WsIndexedDbSyncAdapter({
      roomCode: room.code,
      title: room.title,
      starter: room.starter,
      getToken,
      onRemoteMeta: (meta) => {
        if (meta.role) setRemoteRole(meta.role);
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

  const [inCall, setInCall] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [videoLayout, setVideoLayout] = useState<VideoLayoutMode>('gallery');

  const [participants, setParticipants] = useState<Participant[]>([
    { id: 'self', name: `${userName.split(' ')[0] ?? 'You'} (host)`, isHost: true },
    { id: 'priya', name: 'Priya', isTalking: true },
    { id: 'arjun', name: 'Arjun' },
  ]);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([
    { id: 'req-rahul', name: 'Rahul' },
  ]);
  const [messages, setMessages] = useState<RoomChatMessage[]>([
    {
      id: 'msg-1',
      sender: 'Priya',
      recipient: 'Everyone',
      text: 'Starting with the rate limiter flow — should Redis fail open?',
      createdAt: Date.now() - 60_000,
      pin:
        room.starter === 'rate-limiter'
          ? { label: 'Go to Redis Cache', x: 710, y: 312, zoom: 1.3 }
          : undefined,
    },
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

  const handleSendMessage = (recipient: string, text: string, attachPin: boolean) => {
    let pin: RoomChatMessage['pin'];
    if (attachPin && boardRef.current) {
      const cam = session.getCamera();
      const w = boardRef.current.clientWidth;
      const h = boardRef.current.clientHeight;
      const centerX = (w / 2 - cam.offsetX) / cam.zoom;
      const centerY = (h / 2 - cam.offsetY) / cam.zoom;
      pin = {
        label: `Pinned view (${Math.round(cam.zoom * 100)}%)`,
        x: centerX,
        y: centerY,
        zoom: cam.zoom,
      };
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now().toString(36)}`,
        sender: 'You',
        recipient,
        text,
        createdAt: Date.now(),
        pin,
      },
    ]);
  };

  const handleJumpToPin = (msg: RoomChatMessage) => {
    if (!msg.pin || !boardRef.current) return;
    session.flyToWorldPoint(
      msg.pin.x,
      msg.pin.y,
      msg.pin.zoom,
      boardRef.current.clientWidth,
      boardRef.current.clientHeight,
    );
    onToast(`Jumped to ${msg.pin.label}`);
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
        onCopyRoomCode={() => onCopyCode(snapshot.roomCode)}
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
            messages={messages}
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
            onDeleteMessage={(id) => setMessages((prev) => prev.filter((m) => m.id !== id))}
            onJumpToPin={handleJumpToPin}
            inCall={inCall}
            onJoinCall={() => setInCall(true)}
            onLeaveCall={() => {
              setInCall(false);
              setSharing(false);
            }}
            micOn={micOn}
            onToggleMic={() => setMicOn((v) => !v)}
            camOn={camOn}
            onToggleCam={() => setCamOn((v) => !v)}
            sharing={sharing}
            onToggleShare={() => setSharing((v) => !v)}
            videoLayout={videoLayout}
            onVideoLayoutChange={setVideoLayout}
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
        participants={participants}
        micOn={micOn}
        camOn={camOn}
        onToast={onToast}
      />
    </div>
  );
}
