import React, { useRef, useState } from 'react';
import {
  exportBoardAsJpg,
  exportBoardAsJson,
  exportBoardAsPng,
  exportBoardAsSvg,
  importBoardFromJson,
} from '../canvas/exportBoard';
import type { Participant } from '../ports/appPorts';
import type { BoardSession } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';

export type ActiveModal = null | 'templates' | 'ai' | 'export' | 'devices' | 'theater';

interface RoomModalsProps {
  activeModal: ActiveModal;
  onClose: () => void;
  session: BoardSession;
  participants: readonly Participant[];
  micOn: boolean;
  camOn: boolean;
  onToast: (msg: string) => void;
}

export function RoomModals({
  activeModal,
  onClose,
  session,
  participants,
  micOn,
  camOn,
  onToast,
}: RoomModalsProps) {
  const [aiPrompt, setAiPrompt] = useState('A 3-step flowchart for user login');
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!activeModal) return null;

  const snap = session.getSnapshot();

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = importBoardFromJson(text, session.store);
      session.setTitle(result.title);
      session.fitToContent();
      onToast(`Imported ${result.count} elements`);
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to import JSON');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(27, 29, 77, 0.44)', backdropFilter: 'blur(3px)' }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="sb-card sb-popover-enter w-full max-w-[540px] p-5"
        style={{ boxShadow: 'var(--sb-shadow-lg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="m-0 text-[18px] font-bold">
            {activeModal === 'templates' && 'Choose a template'}
            {activeModal === 'ai' && 'AI diagram generator'}
            {activeModal === 'export' && 'Save and export'}
            {activeModal === 'devices' && 'Audio and video settings'}
            {activeModal === 'theater' && 'Theater view'}
          </h3>
          <button type="button" className="sb-btn px-2.5 py-1 text-[13px]" onClick={onClose}>
            <SvgIcon paths={TOOL_ICONS.close} size={15} />
            Close
          </button>
        </div>

        {activeModal === 'templates' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {[
              { id: 'brainstorming' as const, title: 'Brainstorming', desc: '3 colorful sticky idea cards' },
              { id: 'kanban' as const, title: 'Kanban board', desc: 'To do / Doing / Done columns' },
              { id: 'flow' as const, title: 'Simple flow', desc: '3-step connected architecture flow' },
              { id: 'rate-limiter' as const, title: 'Rate limiter architecture', desc: 'VPC, API Gateway, Redis & Postgres' },
            ].map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="sb-btn flex-col items-start gap-0.5 p-3 text-left"
                onClick={() => {
                  session.insertTemplate(tpl.id);
                  onClose();
                }}
              >
                <b className="text-[14px]">{tpl.title}</b>
                <span className="text-[12px] font-normal" style={{ color: 'var(--sb-mute)' }}>
                  {tpl.desc}
                </span>
              </button>
            ))}
            <button
              type="button"
              className="sb-btn sm:col-span-2 justify-between p-3 text-left"
              onClick={() => {
                session.insertTemplate('stress-1500');
                onClose();
              }}
            >
              <span>
                <b className="block text-[14px]">Seed 1,500 mixed objects</b>
                <span className="text-[12px] font-normal" style={{ color: 'var(--sb-mute)' }}>
                  R-tree culling &amp; FPS benchmark mode
                </span>
              </span>
              <span className="font-mono-tab text-[12px] font-semibold" style={{ color: 'var(--sb-blue)' }}>
                60fps test
              </span>
            </button>
          </div>
        )}

        {activeModal === 'ai' && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!aiPrompt.trim()) return;
              session.generateDiagramFromPrompt(aiPrompt.trim());
              onClose();
            }}
          >
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              placeholder="e.g. Design a URL shortener with Redis cache and sharded store"
              className="sb-input resize-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button type="submit" className="sb-btn sb-btn-primary font-semibold">
                Generate
              </button>
              <button
                type="button"
                className="sb-btn text-[12.5px]"
                onClick={() => setAiPrompt('Design a URL shortener with Redis cache')}
              >
                URL shortener
              </button>
              <button
                type="button"
                className="sb-btn text-[12.5px]"
                onClick={() => setAiPrompt('Realtime chat system with WebSocket gateway')}
              >
                Chat system
              </button>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--sb-mute)' }}>
              Generates editable native CRDT nodes locally (LLM + ELK.js server hook lands in Phase 7).
            </p>
          </form>
        )}

        {activeModal === 'export' && (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              className="sb-btn py-2.5 font-semibold"
              onClick={() => {
                void exportBoardAsPng(session.store.getElements(), snap.title).then(() =>
                  onToast('Exported PNG'),
                );
                onClose();
              }}
            >
              <SvgIcon paths={TOOL_ICONS.download} size={15} />
              Export PNG
            </button>
            <button
              type="button"
              className="sb-btn py-2.5 font-semibold"
              onClick={() => {
                void exportBoardAsJpg(session.store.getElements(), snap.title).then(() =>
                  onToast('Exported JPG'),
                );
                onClose();
              }}
            >
              <SvgIcon paths={TOOL_ICONS.download} size={15} />
              Export JPG
            </button>
            <button
              type="button"
              className="sb-btn py-2.5 font-semibold"
              onClick={() => {
                exportBoardAsSvg(session.store.getElements(), snap.title);
                onToast('Exported SVG');
                onClose();
              }}
            >
              <SvgIcon paths={TOOL_ICONS.download} size={15} />
              Export SVG
            </button>
            <button
              type="button"
              className="sb-btn py-2.5 font-semibold"
              onClick={() => {
                exportBoardAsJson(snap.title, snap.roomCode, session.store.getSnapshot());
                onToast('Exported SyncBoard JSON');
                onClose();
              }}
            >
              <SvgIcon paths={TOOL_ICONS.download} size={15} />
              Export JSON
            </button>
            <button
              type="button"
              className="sb-btn sm:col-span-2 py-2.5 font-semibold"
              onClick={() => fileRef.current?.click()}
            >
              <SvgIcon paths={TOOL_ICONS.upload} size={15} />
              Import JSON
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleImportFile(e)}
            />
          </div>
        )}

        {activeModal === 'devices' && (
          <div className="flex flex-col gap-3">
            {['Camera', 'Microphone', 'Speaker'].map((label) => (
              <label key={label} className="flex flex-col gap-1 text-[13.5px] font-medium">
                {label}
                <select className="sb-input">
                  <option>Default {label.toLowerCase()}</option>
                </select>
              </label>
            ))}
            <div>
              <button
                type="button"
                className="sb-btn"
                onClick={() => onToast('Test sound played (simulated in Phase 2)')}
              >
                Play test sound
              </button>
            </div>
          </div>
        )}

        {activeModal === 'theater' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {participants.map((p) => {
              const isSelf = Boolean(p.isHost);
              const muted = isSelf ? !micOn : p.muted;
              const camOff = isSelf ? !camOn : p.cameraOff;
              return (
                <div
                  key={p.id}
                  className={`sb-tile ${p.isTalking ? 'sb-tile-talk' : ''}`}
                >
                  {camOff ? (
                    <SvgIcon paths={TOOL_ICONS.camOff} size={28} className="opacity-70" />
                  ) : (
                    p.name.charAt(0).toUpperCase()
                  )}
                  <small>
                    {p.name}
                    {muted ? ', muted' : ''}
                  </small>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
