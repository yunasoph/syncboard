import React, { useEffect, useRef } from 'react';
import type { RoomRtcSnapshot } from '../ports/rtcPort';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface ScreenShareStageProps {
  rtc: RoomRtcSnapshot;
  onToggleCollapse: () => void;
  onOpenTheater: () => void;
  onStopSharing: () => void;
}

export function ScreenShareStage({
  rtc,
  onToggleCollapse,
  onOpenTheater,
  onStopSharing,
}: ScreenShareStageProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sharer = rtc.participants.find((p) => p.screenSharing);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !sharer?.screenStream || rtc.stageCollapsed) return;
    el.srcObject = sharer.screenStream;
    void el.play().catch(() => {});
    return () => {
      el.srcObject = null;
    };
  }, [sharer?.screenStream, rtc.stageCollapsed]);

  if (rtc.status !== 'connected' || !sharer) return null;

  return (
    <div
      className="sb-float sb-popover-enter absolute left-3 top-16 z-20 flex flex-col gap-2 p-2.5"
      style={{ width: rtc.stageCollapsed ? 'auto' : 'min(440px, calc(100% - 24px))' }}
      aria-label="Screen share stage"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[12px] font-semibold">
          <SvgIcon paths={TOOL_ICONS.screen} size={13} />
          <span className="truncate">
            Screen Share · {sharer.isLocal ? 'You' : sharer.name}
          </span>
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="sb-btn h-6 px-2 text-[11px]"
            onClick={onToggleCollapse}
          >
            {rtc.stageCollapsed ? 'Expand' : 'Collapse'}
          </button>
          <button
            type="button"
            className="sb-btn h-6 px-2 text-[11px]"
            onClick={onOpenTheater}
          >
            Theater
          </button>
          {sharer.isLocal && (
            <button
              type="button"
              className="sb-btn sb-btn-danger h-6 px-2 text-[11px]"
              onClick={onStopSharing}
            >
              Stop
            </button>
          )}
        </div>
      </div>

      {!rtc.stageCollapsed && (
        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#0f1126]">
          {sharer.screenStream ? (
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-contain" />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-4 text-center text-[12.5px] text-white/80">
              {sharer.isLocal ? 'You are sharing your screen' : `${sharer.name} is sharing their screen`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
