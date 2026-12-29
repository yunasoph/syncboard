import React from 'react';
import type { AppRoute } from '../ports/appPorts';
import { BrandMark } from './Icons';

interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
  onOpenDemo: () => void;
}

const FEATURES = [
  {
    title: 'Infinite canvas',
    body: 'Shapes, sticky notes, freehand ink, and 12 architecture nodes — synced locally in under 1 ms.',
  },
  {
    title: 'Built-in meetings',
    body: 'Opt-in video, audio, and screen sharing right beside the board with gallery, speaker, and theater layouts.',
  },
  {
    title: 'Room chat',
    body: 'Message everyone or whisper privately, plus pin messages directly to spots on the canvas.',
  },
  {
    title: 'Live presence',
    body: 'Host join approvals, lockable boards, deterministic SHA-256 hashes, and instant PNG/JPG/JSON export.',
  },
] as const;

export function LandingPage({ onNavigate, onOpenDemo }: LandingPageProps) {
  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sb-header">
        <div className="mr-auto flex items-center gap-2.5">
          <BrandMark size={28} />
          <b className="text-[21px] font-bold tracking-tight">SyncBoard</b>
        </div>
        <button type="button" className="sb-btn sb-btn-ghost" onClick={onOpenDemo}>
          Open demo room
        </button>
        <button type="button" className="sb-btn" onClick={() => onNavigate('login')}>
          Sign in
        </button>
        <button type="button" className="sb-btn sb-btn-primary" onClick={() => onNavigate('register')}>
          Create account
        </button>
      </header>

      <main className="mx-auto w-full max-w-[1040px] flex-1 px-6 py-12 md:py-20">
        <h1
          className="font-bold tracking-[-0.03em]"
          style={{ fontSize: 'clamp(44px, 7vw, 76px)', lineHeight: 1.02 }}
        >
          Draw it out.
          <br />
          Talk it through.
        </h1>

        <p
          className="my-5 max-w-[540px] text-[18px]"
          style={{ color: 'var(--sb-mute)' }}
        >
          A shared whiteboard with video calls, chat, and architecture diagrams in the same tab, so your team can <mark>sketch while they speak</mark>.
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className="sb-btn sb-btn-primary px-5 py-2.5 text-[15px] font-semibold"
            onClick={() => onNavigate('register')}
          >
            Get started free
          </button>
          <button
            type="button"
            className="sb-btn px-5 py-2.5 text-[15px] font-semibold"
            onClick={onOpenDemo}
          >
            Launch live board
          </button>
        </div>

        <div className="mt-14 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div key={f.title} className="sb-card flex flex-col gap-1.5">
              <b className="text-[16px] font-bold">{f.title}</b>
              <p className="m-0 text-[14px]" style={{ color: 'var(--sb-mute)' }}>
                {f.body}
              </p>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
