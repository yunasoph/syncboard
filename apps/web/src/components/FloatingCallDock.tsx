import React from 'react';
import type { RoomRtcSnapshot } from '../ports/rtcPort';
import { SvgIcon, TOOL_ICONS } from './Icons';
import { VideoMediaTile } from './VideoMediaTile';

interface FloatingCallDockProps {
  rtc: RoomRtcSnapshot;
  visible: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleHand: () => void;
  onDockToGrid: () => void;
  onLeaveCall: () => void;
}

export function FloatingCallDock({
  rtc,
  visible,
  onToggleMic,
  onToggleCam,
  onToggleHand,
  onDockToGrid,
  onLeaveCall,
}: FloatingCallDockProps) {
  if (!visible || rtc.status !== 'connected') return null;

  const rttHealthy = rtc.telemetry.rttMs === null || rtc.telemetry.rttMs < 180;

  return (
    <div
      className="sb-float sb-popover-enter absolute right-3 top-16 z-20 flex flex-col gap-2 p-2.5"
      aria-label="Floating call dock"
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="font-mono-tab inline-flex items-center gap-1.5 text-[11px] font-medium">
          <span
            className="h-2 w-2 rounded-full"
            style={{ background: rttHealthy ? 'var(--sb-green)' : 'var(--sb-amber)' }}
          />
          {rtc.telemetry.rttMs !== null ? `${rtc.telemetry.rttMs}ms` : '--ms'} ·{' '}
          {rtc.telemetry.packetLossPct.toFixed(1)}% · {rtc.telemetry.path}
        </span>
        <span className="font-mono-tab text-[10.5px]" style={{ color: 'var(--sb-mute)' }}>
          {rtc.participants.length}/{rtc.telemetry.maxParticipants}
        </span>
      </div>

      <div className="grid max-w-[340px] grid-cols-2 gap-1.5 sm:grid-cols-3">
        {rtc.participants.map((p) => (
          <VideoMediaTile key={p.peerId} participant={p} size="floating" />
        ))}
      </div>

      <div className="flex items-center gap-1 border-t pt-2" style={{ borderColor: 'var(--sb-line)' }}>
        <button
          type="button"
          className={`sb-btn h-7 flex-1 px-2 text-[11.5px] ${!rtc.micOn ? 'sb-btn-danger' : ''}`}
          onClick={onToggleMic}
          title={rtc.micOn ? 'Mute microphone' : 'Unmute microphone'}
        >
          <SvgIcon paths={rtc.micOn ? TOOL_ICONS.mic : TOOL_ICONS.micOff} size={13} />
        </button>
        <button
          type="button"
          className={`sb-btn h-7 flex-1 px-2 text-[11.5px] ${!rtc.camOn ? 'sb-btn-danger' : ''}`}
          onClick={onToggleCam}
          title={rtc.camOn ? 'Turn off camera' : 'Turn on camera'}
        >
          <SvgIcon paths={rtc.camOn ? TOOL_ICONS.video : TOOL_ICONS.camOff} size={13} />
        </button>
        <button
          type="button"
          className={`sb-btn h-7 flex-1 px-2 text-[11.5px] ${rtc.handRaised ? 'sb-btn-active' : ''}`}
          onClick={onToggleHand}
          title={rtc.handRaised ? 'Lower hand' : 'Raise hand'}
        >
          <SvgIcon paths={TOOL_ICONS.hand} size={13} />
        </button>
        <button
          type="button"
          className="sb-btn h-7 px-2 text-[11.5px]"
          onClick={onDockToGrid}
          title="Dock back to Video Grid"
        >
          Grid
        </button>
        <button
          type="button"
          className="sb-btn sb-btn-danger h-7 px-2 text-[11.5px]"
          onClick={onLeaveCall}
          title="Leave call"
        >
          Leave
        </button>
      </div>
    </div>
  );
}
