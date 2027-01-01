import React, { useEffect, useRef, useState } from 'react';
import {
  exportBoardAsJpg,
  exportBoardAsJson,
  exportBoardAsPng,
  exportBoardAsSvg,
  importBoardFromJson,
} from '../canvas/exportBoard';
import type { RoomRtcSnapshot } from '../ports/rtcPort';
import type { BoardSession } from '../session/boardSession';
import { SvgIcon, TOOL_ICONS } from './Icons';
import { VideoMediaTile } from './VideoMediaTile';

export type ActiveModal = null | 'templates' | 'ai' | 'export' | 'devices' | 'theater';

interface RoomModalsProps {
  activeModal: ActiveModal;
  onClose: () => void;
  session: BoardSession;
  rtc: RoomRtcSnapshot;
  onRefreshDevices: () => void;
  onSelectDevice: (kind: 'camera' | 'microphone' | 'speaker', deviceId: string) => void;
  onToast: (msg: string) => void;
}

function playTestChime(): void {
  if (typeof AudioContext === 'undefined') return;
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(659.25, ctx.currentTime + 0.16);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
    setTimeout(() => void ctx.close().catch(() => {}), 500);
  } catch {
    // Ignore audio output errors
  }
}

export function RoomModals({
  activeModal,
  onClose,
  session,
  rtc,
  onRefreshDevices,
  onSelectDevice,
  onToast,
}: RoomModalsProps) {
  const [aiPrompt, setAiPrompt] = useState('A 3-step flowchart for user login');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const theaterScreenRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (activeModal === 'devices') {
      onRefreshDevices();
    }
  }, [activeModal, onRefreshDevices]);

  const theaterSharer = rtc.participants.find((p) => p.screenSharing && p.screenStream);
  useEffect(() => {
    const el = theaterScreenRef.current;
    if (!el || activeModal !== 'theater' || !theaterSharer?.screenStream) return;
    el.srcObject = theaterSharer.screenStream;
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [activeModal, theaterSharer?.screenStream]);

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
            <label className="flex flex-col gap-1 text-[13.5px] font-medium">
              Camera
              <select
                className="sb-input"
                value={rtc.devices.selectedCameraId}
                onChange={(e) => onSelectDevice('camera', e.target.value)}
              >
                {rtc.devices.cameras.length === 0 ? (
                  <option value="">No camera detected</option>
                ) : (
                  rtc.devices.cameras.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13.5px] font-medium">
              Microphone
              <select
                className="sb-input"
                value={rtc.devices.selectedMicId}
                onChange={(e) => onSelectDevice('microphone', e.target.value)}
              >
                {rtc.devices.microphones.length === 0 ? (
                  <option value="">No microphone detected</option>
                ) : (
                  rtc.devices.microphones.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-[13.5px] font-medium">
              Speaker
              <select
                className="sb-input"
                value={rtc.devices.selectedSpeakerId}
                onChange={(e) => onSelectDevice('speaker', e.target.value)}
              >
                {rtc.devices.speakers.length === 0 ? (
                  <option value="">Default speaker</option>
                ) : (
                  rtc.devices.speakers.map((d) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label}
                    </option>
                  ))
                )}
              </select>
            </label>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                className="sb-btn"
                onClick={() => {
                  playTestChime();
                  onToast('Test chime played');
                }}
              >
                Play test sound
              </button>
              <button type="button" className="sb-btn" onClick={onRefreshDevices}>
                Refresh devices
              </button>
            </div>
          </div>
        )}

        {activeModal === 'theater' && (
          <div className="flex flex-col gap-3">
            {theaterSharer && (
              <div className="overflow-hidden rounded-xl bg-[#0f1126]">
                <video
                  ref={theaterScreenRef}
                  autoPlay
                  playsInline
                  muted
                  className="aspect-video w-full object-contain"
                />
              </div>
            )}
            {rtc.participants.length === 0 ? (
              <p className="py-6 text-center text-[13px]" style={{ color: 'var(--sb-mute)' }}>
                Join the video call to view participants in Theater mode.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {rtc.participants.map((p) => (
                  <VideoMediaTile key={p.peerId} participant={p} size="theater" />
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
