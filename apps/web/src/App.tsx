import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LocalAuthSessionAdapter,
  LocalRoomDirectoryAdapter,
} from './adapters/localAppAdapters';
import { AuthPage } from './components/AuthPage';
import { DashboardPage } from './components/DashboardPage';
import { LandingPage } from './components/LandingPage';
import { RoomWorkspace } from './components/RoomWorkspace';
import { ToastHost } from './components/ToastHost';
import { WaitingRoomPage } from './components/WaitingRoomPage';
import type { AppRoute, RoomSummary, UserProfile } from './ports/appPorts';

function parseHashRoute(): AppRoute {
  const raw = window.location.hash.replace(/^#/, '');
  if (
    raw === 'home' ||
    raw === 'login' ||
    raw === 'register' ||
    raw === 'dash' ||
    raw === 'wait' ||
    raw === 'room'
  ) {
    return raw;
  }
  return 'home';
}

export function App() {
  const authPort = useMemo(() => new LocalAuthSessionAdapter(), []);
  const roomPort = useMemo(() => new LocalRoomDirectoryAdapter(), []);

  const [route, setRoute] = useState<AppRoute>(() => parseHashRoute());
  const [user, setUser] = useState<UserProfile | null>(() => authPort.getCurrentUser());
  const [rooms, setRooms] = useState<RoomSummary[]>(() => roomPort.listRooms());
  const [activeRoom, setActiveRoom] = useState<RoomSummary>(() => {
    const list = roomPort.listRooms();
    return list[0] ?? {
      id: 'room-demo',
      code: 'SYNC-3KQ8M',
      title: 'Rate limiter architecture',
      participantCount: 3,
      starter: 'rate-limiter',
      updatedAt: Date.now(),
    };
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

  const navigate = useCallback((next: AppRoute) => {
    window.location.hash = next;
    setRoute(next);
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(parseHashRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const copyCode = useCallback(
    (code: string) => {
      if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(code).catch(() => undefined);
      }
      showToast(`Copied ${code}`);
    },
    [showToast],
  );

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
        onSubmitLogin={(email, password) => {
          const signedIn = authPort.signIn(email, password);
          setUser(signedIn);
          setRooms(roomPort.listRooms());
          navigate('dash');
          return signedIn;
        }}
        onSubmitRegister={(fullName, email, password) => {
          const created = authPort.register(fullName, email, password);
          setUser(created);
          setRooms(roomPort.listRooms());
          navigate('dash');
          return created;
        }}
        onContinueGuest={() => {
          const guest = authPort.continueAsGuest();
          setUser(guest);
          setRooms(roomPort.listRooms());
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
          const created = roomPort.createRoom(title, 'blank');
          setRooms(roomPort.listRooms());
          setActiveRoom(created);
          navigate('room');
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
          navigate('room');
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
          navigate('room');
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
          navigate('room');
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
