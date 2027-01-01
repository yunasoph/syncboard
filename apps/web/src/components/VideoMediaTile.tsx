import React, { useEffect, useRef } from 'react';
import type { RtcParticipantView } from '../ports/rtcPort';
import { SvgIcon, TOOL_ICONS } from './Icons';

interface VideoMediaTileProps {
  participant: RtcParticipantView;
  size?: 'panel' | 'floating' | 'theater';
}

export function VideoMediaTile({ participant, size = 'panel' }: VideoMediaTileProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const showVideo = !participant.cameraOff && Boolean(participant.cameraStream);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (showVideo && participant.cameraStream) {
      el.srcObject = participant.cameraStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [participant.cameraStream, showVideo]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || participant.isLocal) return;
    if (participant.audioStream) {
      el.srcObject = participant.audioStream;
      void el.play().catch(() => {});
    } else {
      el.srcObject = null;
    }
  }, [participant.audioStream, participant.isLocal]);

  const initial = (participant.name.trim().charAt(0) || '?').toUpperCase();
  const isFloating = size === 'floating';

  return (
    <div
      className={`sb-tile ${participant.isSpeaking ? 'sb-tile-talk' : ''} ${
        isFloating ? 'h-[68px] w-[108px] aspect-auto text-[18px]' : ''
      } ${size === 'theater' ? 'min-h-[180px] text-[34px]' : ''}`}
      style={{
        background: showVideo ? '#0f1126' : '#1b1d4d',
      }}
    >
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted={participant.isLocal}
          className="h-full w-full object-cover"
          style={participant.isLocal ? { transform: 'scaleX(-1)' } : undefined}
        />
      ) : (
        <span
          className="flex items-center justify-center rounded-full font-bold text-white"
          style={{
            width: isFloating ? 34 : size === 'theater' ? 68 : 42,
            height: isFloating ? 34 : size === 'theater' ? 68 : 42,
            background: participant.color || 'var(--sb-blue)',
            fontSize: isFloating ? 15 : size === 'theater' ? 28 : 18,
          }}
        >
          {initial}
        </span>
      )}

      {!participant.isLocal && participant.audioStream && (
        <audio ref={audioRef} autoPlay className="hidden" />
      )}

      {/* Top status badges */}
      <div className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-1">
        {participant.screenSharing && (
          <span
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-white"
            style={{ background: 'rgba(68, 56, 214, 0.9)' }}
            title="Sharing screen"
          >
            <SvgIcon paths={TOOL_ICONS.screen} size={10} />
          </span>
        )}
        {participant.handRaised && (
          <span
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-semibold"
            style={{ background: 'var(--sb-mark)', color: '#1b1d4d' }}
            title="Hand raised"
          >
            <SvgIcon paths={TOOL_ICONS.hand} size={10} />
            {!isFloating && 'Hand'}
          </span>
        )}
      </div>

      {/* Bottom name + mute chip */}
      <small className="flex max-w-[calc(100%-12px)] items-center gap-1 truncate">
        <span className="truncate">
          {participant.name}
          {participant.isLocal ? ' (you)' : ''}
        </span>
        {participant.muted && (
          <SvgIcon paths={TOOL_ICONS.micOff} size={10} className="shrink-0 opacity-85" />
        )}
      </small>
    </div>
  );
}
