import React from 'react';
import { BrandMark } from './Icons';

interface WaitingRoomPageProps {
  roomCode: string;
  onApprove: () => void;
  onCancel: () => void;
}

export function WaitingRoomPage({ roomCode, onApprove, onCancel }: WaitingRoomPageProps) {
  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sb-header">
        <div className="mr-auto flex items-center gap-2.5">
          <BrandMark size={28} />
          <b className="text-[21px] font-bold tracking-tight">SyncBoard</b>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[420px] flex-1 items-start px-5 pt-[14vh]">
        <div className="sb-card flex w-full flex-col gap-3 p-6">
          <h2 className="m-0 text-[22px] font-bold">Waiting for approval</h2>
          <p className="m-0 text-[14.5px]" style={{ color: 'var(--sb-mute)' }}>
            The host of <span className="font-mono-tab font-semibold" style={{ color: 'var(--sb-ink)' }}>{roomCode}</span> needs to let you in.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" className="sb-btn sb-btn-primary font-semibold" onClick={onApprove}>
              Simulate approval
            </button>
            <button type="button" className="sb-btn" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
