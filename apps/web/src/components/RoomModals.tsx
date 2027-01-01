import React, { useEffect, useRef, useState } from 'react';
import {
  exportBoardAsJpg,
  exportBoardAsJson,
  exportBoardAsPng,
  exportBoardAsSvg,
  importBoardFromJson,
} from '../canvas/exportBoard';
import type { AiDiagramPort, AiDiagramResult } from '../ports/aiDiagramPort';
import type { BoardRole, BoardVisibility } from '../ports/appPorts';
import type { RoomRtcSnapshot } from '../ports/rtcPort';
import type { BoardSession } from '../session/boardSession';
import { STARTER_TEMPLATES } from '../templates/starterTemplates';
import { SvgIcon, TOOL_ICONS } from './Icons';
import { VideoMediaTile } from './VideoMediaTile';

export type ActiveModal = null | 'templates' | 'ai' | 'export' | 'devices' | 'theater' | 'share';

const AI_PROMPTS = [
  { label: 'URL shortener', prompt: 'Design a URL shortener with Redis cache and sharded Postgres' },
  { label: 'Checkout flow', prompt: 'Event-driven checkout microservices with Kafka queue and billing worker' },
  { label: 'Sprint retro', prompt: '4-column sprint retrospective board with sticky notes' },
  { label: 'RAG pipeline', prompt: 'RAG inference pipeline with API gateway, vector store, and GPU workers' },
] as const;

interface RoomModalsProps {
  activeModal: ActiveModal;
  onClose: () => void;
  session: BoardSession;
  aiPort: AiDiagramPort;
  rtc: RoomRtcSnapshot;
  boardRole: BoardRole;
  boardVisibility: BoardVisibility;
  onChangeVisibility: (next: BoardVisibility) => Promise<void>;
  onCopyCode: (code: string) => void;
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
  aiPort,
  rtc,
  boardRole,
  boardVisibility,
  onChangeVisibility,
  onCopyCode,
  onRefreshDevices,
  onSelectDevice,
  onToast,
}: RoomModalsProps) {
  const [aiPrompt, setAiPrompt] = useState('Design a URL shortener with Redis cache and sharded Postgres');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [lastAiRun, setLastAiRun] = useState<AiDiagramResult | null>(null);
  const [savingVisibility, setSavingVisibility] = useState(false);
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

  const runAiGeneration = async () => {
    const prompt = aiPrompt.trim();
    if (!prompt || aiBusy) return;
    if (snap.locked) {
      onToast('Unlock the board first');
      return;
    }
    setAiBusy(true);
    setAiError(null);
    try {
      const result = await aiPort.generateDiagram({
        roomCode: snap.roomCode,
        prompt,
      });
      session.applyExternalAiDiagram(result.ops, result.batchId, result.elementIds);
      setLastAiRun(result);
      onToast(`Generated "${result.title}" (${result.nodeCount} nodes · ${Math.round(result.layoutMs)}ms layout)`);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Diagram generation failed.';
      setAiError(msg);
      onToast(msg);
    } finally {
      setAiBusy(false);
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
        className="sb-card sb-popover-enter w-full max-w-[580px] p-5"
        style={{ boxShadow: 'var(--sb-shadow-lg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="m-0 text-[18px] font-bold">
            {activeModal === 'templates' && 'Starter templates'}
            {activeModal === 'ai' && 'AI diagram studio'}
            {activeModal === 'export' && 'Save and export'}
            {activeModal === 'devices' && 'Audio and video settings'}
            {activeModal === 'theater' && 'Theater view'}
            {activeModal === 'share' && 'Share & permissions'}
          </h3>
          <button type="button" className="sb-btn px-2.5 py-1 text-[13px]" onClick={onClose}>
            <SvgIcon paths={TOOL_ICONS.close} size={15} />
            Close
          </button>
        </div>

        {activeModal === 'templates' && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-[12px]" style={{ color: 'var(--sb-mute)' }}>
              <span>4 bundled templates · zero API calls · instant offline insert</span>
              <span className="font-mono-tab rounded-full border px-2 py-0.5 text-[11px]" style={{ borderColor: 'var(--sb-line)', background: 'var(--sb-surface-subtle)' }}>
                Ctrl+Z undo
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="sb-btn min-w-0 flex-col items-start justify-start gap-1 whitespace-normal p-3.5 text-left"
                  onClick={() => {
                    session.insertTemplate(tpl.id);
                    onClose();
                  }}
                >
                  <span className="flex w-full min-w-0 items-start justify-between gap-2">
                    <b className="min-w-0 flex-1 text-[14px] leading-snug">{tpl.title}</b>
                    <span
                      className="shrink-0 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                      style={{ background: 'var(--sb-blue-soft)', color: 'var(--sb-blue)' }}
                    >
                      {tpl.category}
                    </span>
                  </span>
                  <span className="w-full text-[12px] font-normal leading-snug" style={{ color: 'var(--sb-mute)' }}>
                    {tpl.description}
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
                    R-tree spatial culling &amp; 60fps render benchmark
                  </span>
                </span>
                <span className="font-mono-tab text-[12px] font-semibold" style={{ color: 'var(--sb-blue)' }}>
                  60fps test
                </span>
              </button>
            </div>
          </div>
        )}

        {activeModal === 'ai' && (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void runAiGeneration();
            }}
          >
            <textarea
              rows={3}
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void runAiGeneration();
                }
              }}
              placeholder="e.g. Design a URL shortener with Redis cache and sharded Postgres"
              className="sb-input resize-none"
              disabled={aiBusy}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {AI_PROMPTS.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={aiBusy}
                  className="sb-btn px-2.5 py-1 text-[12px]"
                  onClick={() => setAiPrompt(chip.prompt)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            {aiError && (
              <div
                className="rounded-lg border px-3 py-2 text-[12.5px]"
                style={{
                  borderColor: 'color-mix(in srgb, var(--sb-red) 45%, var(--sb-line))',
                  background: 'color-mix(in srgb, var(--sb-red) 8%, transparent)',
                  color: 'var(--sb-red)',
                }}
              >
                {aiError}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={aiBusy || !aiPrompt.trim()}
                  className="sb-btn sb-btn-primary px-4 py-2 font-semibold"
                >
                  <SvgIcon paths={TOOL_ICONS.sparkles} size={14} />
                  {aiBusy ? 'Generating & laying out...' : 'Generate diagram'}
                </button>
                <span className="text-[11.5px]" style={{ color: 'var(--sb-mute)' }}>
                  <kbd className="sb-kbd">Ctrl+Enter</kbd>
                </span>
              </div>
              <span className="font-mono-tab text-[11px]" style={{ color: 'var(--sb-mute)' }}>
                {lastAiRun
                  ? `${lastAiRun.nodeCount}n · ${lastAiRun.edgeCount}e · ${Math.round(lastAiRun.layoutMs)}ms · ${lastAiRun.quota.remaining}/${lastAiRun.quota.limit} left`
                  : 'Structured Output + ELK.js'}
              </span>
            </div>
            <p className="m-0 text-[12px]" style={{ color: 'var(--sb-mute)' }}>
              Commits native editable CRDT elements as a single atomic batch — press <kbd className="sb-kbd">Ctrl+Z</kbd> once to revert the whole diagram.
            </p>
          </form>
        )}

        {activeModal === 'share' && (
          <div className="flex flex-col gap-4">
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
              style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)' }}
            >
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--sb-mute)' }}>
                  Room code
                </div>
                <div className="font-mono-tab text-[18px] font-bold">{snap.roomCode}</div>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className="rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase"
                  style={{ borderColor: 'var(--sb-line)', background: 'var(--sb-surface)', color: 'var(--sb-blue)' }}
                >
                  {boardRole}
                </span>
                <button
                  type="button"
                  className="sb-btn px-2.5 py-1.5 text-[12.5px]"
                  onClick={() => onCopyCode(snap.roomCode)}
                >
                  Copy code
                </button>
                <button
                  type="button"
                  className="sb-btn sb-btn-primary px-2.5 py-1.5 text-[12.5px] font-semibold"
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(window.location.href).catch(() => {});
                    }
                    onToast('Room invite link copied');
                  }}
                >
                  Copy link
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="text-[12px] font-semibold">Board visibility &amp; RBAC</div>
              {(
                [
                  { id: 'PUBLIC_EDIT' as const, title: 'Public edit', desc: 'Anyone with the room code can draw and chat.' },
                  { id: 'PUBLIC_VIEW' as const, title: 'Public view (read-only)', desc: 'Guests can inspect and replay; server rejects edits.' },
                  { id: 'PRIVATE' as const, title: 'Private (approval required)', desc: 'Host must approve guests before granting access.' },
                ]
              ).map((opt) => {
                const active = boardVisibility === opt.id;
                const disabled = boardRole !== 'OWNER' || savingVisibility;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSavingVisibility(true);
                      void onChangeVisibility(opt.id).finally(() => setSavingVisibility(false));
                    }}
                    className={`sb-btn min-w-0 flex-col items-start gap-0.5 whitespace-normal p-3 text-left ${active ? 'sb-btn-active' : ''}`}
                  >
                    <b className="text-[13.5px]">{opt.title}</b>
                    <span
                      className="text-[12px] font-normal"
                      style={{ color: active ? 'rgba(255,255,255,0.86)' : 'var(--sb-mute)' }}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
              {boardRole !== 'OWNER' && (
                <p className="m-0 text-[12px]" style={{ color: 'var(--sb-mute)' }}>
                  Only the board owner can change visibility settings.
                </p>
              )}
            </div>
          </div>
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
