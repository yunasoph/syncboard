import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HybridAuthSessionAdapter,
  HybridRoomDirectoryAdapter,
} from './adapters/remoteAppAdapters';
import { AuthPage } from './components/AuthPage';
import { DashboardPage } from './components/DashboardPage';
import { LandingPage } from './components/LandingPage';
import { RoomWorkspace } from './components/RoomWorkspace';
import { ToastHost } from './components/ToastHost';
import { WaitingRoomPage } from './components/WaitingRoomPage';
import type { AppRoute, RoomSummary, UserProfile } from './ports/appPorts';

function parseHashLocation(): { route: AppRoute; code: string | null } {
  const raw = window.location.hash.replace(/^#/, '');
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart ?? '');
  const code = params.get('code')?.trim().toUpperCase() || null;
  if (
    pathPart === 'home' ||
    pathPart === 'login' ||
    pathPart === 'register' ||
    pathPart === 'dash' ||
    pathPart === 'wait' ||
    pathPart === 'room'
  ) {
    return { route: pathPart, code };
  }
  return { route: 'home', code: null };
}

export function App() {
  const authPort = useMemo(() => new HybridAuthSessionAdapter(), []);
  const roomPort = useMemo(() => new HybridRoomDirectoryAdapter(authPort), [authPort]);

  const initialLoc = useMemo(() => parseHashLocation(), []);
  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [user, setUser] = useState<UserProfile | null>(() => authPort.getCurrentUser());
  const [rooms, setRooms] = useState<RoomSummary[]>(() => roomPort.listRooms());
  const [activeRoom, setActiveRoom] = useState<RoomSummary>(() => {
    const list = roomPort.listRooms();
    if (initialLoc.code) {
      return (
        list.find((r) => r.code.toUpperCase() === initialLoc.code) ?? {
          id: `room-${initialLoc.code}`,
          code: initialLoc.code,
          title: `Room ${initialLoc.code}`,
          participantCount: 1,
          starter: initialLoc.code === 'SYNC-3KQ8M' ? 'rate-limiter' : 'blank',
          updatedAt: Date.now(),
        }
      );
    }
    return (
      list[0] ?? {
        id: 'room-demo',
        code: 'SYNC-3KQ8M',
        title: 'Rate limiter architecture',
        participantCount: 3,
        starter: 'rate-limiter',
        updatedAt: Date.now(),
      }
    );
  });
  const [waitingCode, setWaitingCode] = useState('SYNC-7X29P');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
    }
    toastTimer.current = window.setTimeout(() => {
      setToast(null);
      toastTimer.current = null;
    }, 2400);
  }, []);

  const navigate = useCallback((next: AppRoute, roomCode?: string) => {
    window.location.hash = roomCode ? `${next}?code=${encodeURIComponent(roomCode)}` : next;
    setRoute(next);
  }, []);

  useEffect(() => {
    void roomPort.syncRoomsFromServer().then((serverRooms) => {
      setRooms(serverRooms);
    });
  }, [roomPort]);

  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashLocation();
      setRoute(parsed.route);
      if (parsed.code) {
        const match = roomPort.findByCode(parsed.code);
        setActiveRoom(
          match ?? {
            id: `room-${parsed.code}`,
            code: parsed.code,
            title: `Room ${parsed.code}`,
            participantCount: 1,
            starter: parsed.code === 'SYNC-3KQ8M' ? 'rate-limiter' : 'blank',
            updatedAt: Date.now(),
          },
        );
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [roomPort]);

  const copyCode = useCallback(
    (code: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).catch(() => undefined);
      }
      showToast(`Copied ${code}`);
    },
    [showToast],
  );

  const getToken = useCallback(() => authPort.getAccessToken(), [authPort]);

  const effectiveUser: UserProfile = user ?? {
    id: 'guest-default',
    fullName: 'Guest Designer',
    email: 'guest@syncboard.local',
    isGuest: true,
  };

  let view: React.ReactNode;
  if (route === 'login' || route === 'register') {
    view = (
      <AuthPage
        mode={route}
        onNavigate={navigate}
        onSubmitLogin={async (email, password) => {
          try {
            const signedIn = await authPort.signInRemote(email, password);
            setUser(signedIn);
            void roomPort.syncRoomsFromServer().then(setRooms);
            navigate('dash');
          } catch (err) {
            if (err instanceof TypeError) {
              const fallback = authPort.signIn(email, password);
              setUser(fallback);
              navigate('dash');
              showToast('Offline mode — signed in locally');
              return;
            }
            throw err;
          }
        }}
        onSubmitRegister={async (fullName, email, password) => {
          try {
            const created = await authPort.registerRemote(fullName, email, password);
            setUser(created);
            void roomPort.syncRoomsFromServer().then(setRooms);
            navigate('dash');
          } catch (err) {
            if (err instanceof TypeError) {
              const fallback = authPort.register(fullName, email, password);
              setUser(fallback);
              navigate('dash');
              showToast('Offline mode — registered locally');
              return;
            }
            throw err;
          }
        }}
        onContinueGuest={() => {
          const guest = authPort.continueAsGuest();
          setUser(guest);
          void roomPort.syncRoomsFromServer().then(setRooms);
          navigate('dash');
        }}
      />
    );
  } else if (route === 'dash') {
    view = (
      <DashboardPage
        user={effectiveUser}
        rooms={rooms}
        onCreateRoom={(title) => {
          void roomPort.createRoomRemote(title, 'blank').then((created) => {
            setRooms(roomPort.listRooms());
            setActiveRoom(created);
            navigate('room', created.code);
          });
        }}
        onJoinRoom={(code) => {
          const existing = roomPort.findByCode(code);
          if (existing) {
            setActiveRoom(existing);
            setWaitingCode(existing.code);
          } else {
            setWaitingCode(code);
            setActiveRoom({
              id: `join-${code}`,
              code,
              title: `Team room ${code}`,
              participantCount: 3,
              starter: 'rate-limiter',
              updatedAt: Date.now(),
            });
          }
          navigate('wait');
        }}
        onOpenRoom={(room) => {
          setActiveRoom(room);
          navigate('room', room.code);
        }}
        onCopyCode={copyCode}
        onDeleteRoom={(code) => {
          roomPort.deleteRoom(code);
          setRooms(roomPort.listRooms());
          showToast('Room deleted');
        }}
        onLogOut={() => {
          authPort.signOut();
          setUser(null);
          navigate('home');
        }}
      />
    );
  } else if (route === 'wait') {
    view = (
      <WaitingRoomPage
        roomCode={waitingCode}
        onApprove={() => {
          navigate('room', activeRoom.code);
          showToast('Host approved your entry');
        }}
        onCancel={() => navigate('dash')}
      />
    );
  } else if (route === 'room') {
    view = (
      <RoomWorkspace
        room={activeRoom}
        userName={effectiveUser.fullName}
        getToken={getToken}
        onRenameRoom={(code, title) => {
          roomPort.renameRoom(code, title);
          setRooms(roomPort.listRooms());
        }}
        onCopyCode={(code) => {
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(code).catch(() => undefined);
          }
          showToast(`Room ID copied: ${code}`);
        }}
        onToast={showToast}
        onLeave={() => navigate(user ? 'dash' : 'home')}
      />
    );
  } else {
    view = (
      <LandingPage
        onNavigate={navigate}
        onOpenDemo={() => {
          const demo = roomPort.findByCode('SYNC-3KQ8M') ?? roomPort.listRooms()[0]!;
          setActiveRoom(demo);
          navigate('room', demo.code);
        }}
      />
    );
  }

  return (
    <>
      {view}
      <ToastHost message={toast} />
    </>
  );
}
