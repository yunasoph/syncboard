import React from 'react';
import type { AppRoute } from '../ports/appPorts';
import { BrandMark } from './Icons';

interface LandingPageProps {
  onNavigate: (route: AppRoute) => void;
  onOpenDemo: () => void;
  onOpenRoomCode: (code: string) => void;
}

const DEMO_BOARDS = [
  {
    code: 'SYNC-3KQ8M',
    badge: 'System Design',
    title: 'Distributed Rate Limiter Architecture',
    desc: 'VPC subnet, API gateway, Redis sliding window, Postgres rules, 129 replay ops & pinned chat notes.',
  },
  {
    code: 'SYNC-4PL8B',
    badge: 'Brainstorm',
    title: 'Product Launch Brainstorm',
    desc: '3 structured frames, colorful sticky notes, freehand ink accents, connectors & launch thread.',
  },
  {
    code: 'SYNC-9CH0S',
    badge: 'Chaos Lab',
    title: 'Blank Chaos Playground',
    desc: 'Clean infinite canvas ready for Split-Screen Offline Chaos Mode and SHA-256 convergence tests.',
  },
] as const;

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

export function LandingPage({ onNavigate, onOpenDemo, onOpenRoomCode }: LandingPageProps) {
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

        <section className="mt-14">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="m-0 text-[24px] font-bold tracking-tight">Explore pre-seeded live boards</h2>
              <p className="m-0 mt-1 text-[14px]" style={{ color: 'var(--sb-mute)' }}>
                Zero login required — open any public demo room directly in your browser.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {DEMO_BOARDS.map((b) => (
              <button
                key={b.code}
                type="button"
                onClick={() => onOpenRoomCode(b.code)}
                className="sb-card flex cursor-pointer flex-col items-start gap-2 whitespace-normal text-left transition-transform hover:-translate-y-0.5"
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span
                    className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                    style={{ background: 'var(--sb-blue-soft)', color: 'var(--sb-blue)' }}
                  >
                    {b.badge}
                  </span>
                  <span className="font-mono-tab text-[11.5px] font-medium" style={{ color: 'var(--sb-mute)' }}>
                    {b.code}
                  </span>
                </div>
                <b className="text-[16px] font-bold leading-snug">{b.title}</b>
                <p className="m-0 text-[13.5px] leading-snug" style={{ color: 'var(--sb-mute)' }}>
                  {b.desc}
                </p>
                <span className="mt-auto pt-1 text-[13px] font-semibold" style={{ color: 'var(--sb-blue)' }}>
                  Open board →
                </span>
              </button>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
