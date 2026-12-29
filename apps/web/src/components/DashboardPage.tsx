import React, { useState } from 'react';
import type { RoomSummary, UserProfile } from '../ports/appPorts';
import { BrandMark } from './Icons';

interface DashboardPageProps {
  user: UserProfile;
  rooms: readonly RoomSummary[];
  onCreateRoom: (title: string) => void;
  onJoinRoom: (code: string) => void;
  onOpenRoom: (room: RoomSummary) => void;
  onCopyCode: (code: string) => void;
  onDeleteRoom: (code: string) => void;
  onLogOut: () => void;
}

export function DashboardPage({
  user,
  rooms,
  onCreateRoom,
  onJoinRoom,
  onOpenRoom,
  onCopyCode,
  onDeleteRoom,
  onLogOut,
}: DashboardPageProps) {
  const [newTitle, setNewTitle] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const firstName = user.fullName.split(' ')[0] ?? user.fullName;

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sb-header">
        <div className="mr-auto flex items-center gap-2.5">
          <BrandMark size={28} />
          <b className="text-[21px] font-bold tracking-tight">SyncBoard</b>
        </div>
        <span className="text-[14px] font-medium" style={{ color: 'var(--sb-mute)' }}>
          {user.fullName}
        </span>
        <button type="button" className="sb-btn" onClick={onLogOut}>
          Log out
        </button>
      </header>

      <main className="mx-auto w-full max-w-[1040px] flex-1 px-6 py-10">
        <h2 className="m-0 mb-5 text-[28px] font-bold tracking-tight">
          Welcome back, {firstName}
        </h2>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <form
            className="sb-card flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!newTitle.trim()) return;
              onCreateRoom(newTitle.trim());
              setNewTitle('');
            }}
          >
            <b className="text-[16px]">Create a room</b>
            <input
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Sprint planning board"
              className="sb-input"
            />
            <div>
              <button type="submit" className="sb-btn sb-btn-primary font-semibold">
                Create room
              </button>
            </div>
          </form>

          <form
            className="sb-card flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!joinCode.trim()) return;
              onJoinRoom(joinCode.trim().toUpperCase());
              setJoinCode('');
            }}
          >
            <b className="text-[16px]">Join a room</b>
            <input
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="SYNC-7X29P"
              className="sb-input font-mono-tab uppercase"
            />
            <div>
              <button type="submit" className="sb-btn font-semibold">
                Ask to join
              </button>
            </div>
          </form>
        </div>

        <h2 className="mb-3 mt-10 text-[20px] font-bold">Recent rooms</h2>
        {rooms.length === 0 ? (
          <p style={{ color: 'var(--sb-mute)' }}>No rooms yet. Create one above to start.</p>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => (
              <div key={room.code} className="sb-card flex flex-col gap-2">
                <b className="truncate text-[16px]">{room.title}</b>
                <p className="m-0 text-[13px]" style={{ color: 'var(--sb-mute)' }}>
                  <span className="font-mono-tab font-medium">{room.code}</span> · {room.participantCount} people
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="sb-btn sb-btn-primary"
                    onClick={() => onOpenRoom(room)}
                  >
                    Open room
                  </button>
                  <button
                    type="button"
                    className="sb-btn"
                    onClick={() => onCopyCode(room.code)}
                  >
                    Copy ID
                  </button>
                  <button
                    type="button"
                    className="sb-btn sb-btn-danger"
                    onClick={() => {
                      if (window.confirm('Delete this room? Its local board will be removed.')) {
                        onDeleteRoom(room.code);
                      }
                    }}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
