import React, { useState } from 'react';
import type {
  JoinRequest,
  Participant,
  RoomChatMessage,
} from '../ports/appPorts';
import type { RoomRtcSnapshot, RtcLayoutMode } from '../ports/rtcPort';
import { SvgIcon, TOOL_ICONS } from './Icons';
import { VideoMediaTile } from './VideoMediaTile';

export type SidePanelTab = 'video' | 'chat' | 'people';
export type VideoLayoutMode = RtcLayoutMode;

interface RoomSidePanelProps {
  tab: SidePanelTab;
  onTabChange: (tab: SidePanelTab) => void;
  participants: readonly Participant[];
  joinRequests: readonly JoinRequest[];
  messages: readonly RoomChatMessage[];
  hasOlderMessages?: boolean;
  loadingMessages?: boolean;
  pendingChatCount?: number;
  pinPreviewLabel?: string | null;
  onLoadOlderMessages?: () => void;
  onAcceptRequest: (req: JoinRequest) => void;
  onRejectRequest: (id: string) => void;
  onRemoveParticipant: (id: string) => void;
  onSendMessage: (recipient: string, text: string, attachPin: boolean) => void;
  onDeleteMessage: (id: string) => void;
  onJumpToPin: (msg: RoomChatMessage) => void;
  rtc: RoomRtcSnapshot;
  onJoinCall: () => void;
  onLeaveCall: () => void;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleShare: () => void;
  onToggleHand: () => void;
  onVideoLayoutChange: (layout: VideoLayoutMode) => void;
  onOpenDevices: () => void;
  onOpenTheater: () => void;
}

function renderMessageTextWithMentions(text: string): React.ReactNode {
  const parts = text.split(/(@[a-zA-Z0-9_.-]+)/g);
  return parts.map((part, idx) => {
    if (!part.startsWith('@') || part.length < 2) {
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    }
    const isEveryone = part.toLowerCase() === '@everyone';
    return (
      <span
        key={idx}
        className="mx-0.5 inline-block rounded-md px-1.5 py-0.5 text-[12px] font-semibold"
        style={
          isEveryone
            ? {
                background: 'var(--sb-mark)',
                color: '#1b1d4d',
              }
            : {
                background: 'var(--sb-blue-soft)',
                color: 'var(--sb-blue)',
              }
        }
      >
        {part}
      </span>
    );
  });
}

export function RoomSidePanel({
  tab,
  onTabChange,
  participants,
  joinRequests,
  messages,
  hasOlderMessages = false,
  loadingMessages = false,
  pendingChatCount = 0,
  pinPreviewLabel = null,
  onLoadOlderMessages,
  onAcceptRequest,
  onRejectRequest,
  onRemoveParticipant,
  onSendMessage,
  onDeleteMessage,
  onJumpToPin,
  rtc,
  onJoinCall,
  onLeaveCall,
  onToggleMic,
  onToggleCam,
  onToggleShare,
  onToggleHand,
  onVideoLayoutChange,
  onOpenDevices,
  onOpenTheater,
}: RoomSidePanelProps) {
  const [recipient, setRecipient] = useState('Everyone');
  const [draft, setDraft] = useState('');
  const [attachPin, setAttachPin] = useState(false);

  const nonHostPeers = participants.filter((p) => !p.isHost);

  return (
    <aside
      className="sb-scroll flex min-h-0 w-full flex-col gap-3 overflow-auto border-t p-3 md:w-[320px] md:shrink-0 md:border-l md:border-t-0"
      style={{ background: 'var(--sb-surface)', borderColor: 'var(--sb-line)' }}
      aria-label="Room panel"
    >
      {/* Tabs */}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onTabChange('video')}
          className={`sb-btn flex-1 px-2 py-1.5 text-[13px] ${tab === 'video' ? 'sb-btn-active' : ''}`}
        >
          <SvgIcon paths={TOOL_ICONS.video} size={14} />
          Video{rtc.roomCallCount > 0 ? ` (${rtc.roomCallCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onTabChange('chat')}
          className={`sb-btn flex-1 px-2 py-1.5 text-[13px] ${tab === 'chat' ? 'sb-btn-active' : ''}`}
        >
          <SvgIcon paths={TOOL_ICONS.chat} size={14} />
          Chat{pendingChatCount > 0 ? ` (${pendingChatCount})` : ''}
        </button>
        <button
          type="button"
          onClick={() => onTabChange('people')}
          className={`sb-btn flex-1 px-2 py-1.5 text-[13px] ${tab === 'people' ? 'sb-btn-active' : ''}`}
        >
          <SvgIcon paths={TOOL_ICONS.people} size={14} />
          People{joinRequests.length > 0 ? ` (${joinRequests.length})` : ''}
        </button>
      </div>

      {/* VIDEO TAB */}
      {tab === 'video' && (
        <div className="flex flex-1 flex-col gap-2.5">
          {rtc.status !== 'connected' ? (
            <div className="sb-card flex flex-col gap-2 p-4 text-center">
              <div className="mx-auto flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium" style={{ borderColor: 'var(--sb-line)', background: 'var(--sb-surface-subtle)' }}>
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ background: rtc.roomCallCount > 0 ? 'var(--sb-green)' : 'var(--sb-mute)' }}
                />
                {rtc.roomCallCount > 0
                  ? `${rtc.roomCallCount} in call · max ${rtc.telemetry.maxParticipants}`
                  : `No active call · max ${rtc.telemetry.maxParticipants}`}
              </div>
              <b className="text-[15px]">Ready to talk it through?</b>
              <p className="m-0 text-[13px]" style={{ color: 'var(--sb-mute)' }}>
                Calls are opt-in. Your camera and mic stay off until you join.
              </p>
              {rtc.error && (
                <p
                  className="m-0 rounded-lg border px-2.5 py-1.5 text-[12px]"
                  style={{
                    borderColor: 'color-mix(in srgb, var(--sb-red) 45%, var(--sb-line))',
                    background: 'color-mix(in srgb, var(--sb-red) 8%, transparent)',
                    color: 'var(--sb-red)',
                  }}
                >
                  {rtc.error}
                </p>
              )}
              <button
                type="button"
                disabled={rtc.status === 'joining'}
                className="sb-btn sb-btn-primary mt-1 w-full py-2 font-semibold"
                onClick={onJoinCall}
              >
                {rtc.status === 'joining' ? 'Joining...' : 'Join video call'}
              </button>
            </div>
          ) : (
            <>
              {/* Live Network Telemetry Pill */}
              <div
                className="flex items-center justify-between gap-2 rounded-[10px] border px-2.5 py-1.5"
                style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)' }}
                title="Live WebRTC network telemetry (sampled every 2s)"
              >
                <span className="font-mono-tab inline-flex min-w-0 items-center gap-1.5 truncate text-[11px] font-medium">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      background:
                        rtc.telemetry.rttMs === null || rtc.telemetry.rttMs < 180
                          ? 'var(--sb-green)'
                          : 'var(--sb-amber)',
                    }}
                  />
                  {rtc.telemetry.rttMs !== null ? `${rtc.telemetry.rttMs}ms RTT` : '--ms RTT'} ·{' '}
                  {rtc.telemetry.packetLossPct.toFixed(1)}% · {rtc.telemetry.path}
                </span>
                <span className="font-mono-tab shrink-0 text-[11px] font-semibold" style={{ color: 'var(--sb-blue)' }}>
                  {rtc.participants.length}/{rtc.telemetry.maxParticipants}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(['grid', 'speaker', 'floating'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onVideoLayoutChange(mode)}
                    className={`sb-btn px-2.5 py-1 text-[12px] capitalize ${
                      rtc.layoutMode === mode ? 'sb-btn-active' : ''
                    }`}
                  >
                    {mode}
                  </button>
                ))}
                <button
                  type="button"
                  className="sb-btn px-2.5 py-1 text-[12px]"
                  onClick={onOpenTheater}
                >
                  Theater
                </button>
              </div>

              {rtc.screenSharing && (
                <div
                  className="rounded-[10px] border px-3 py-1.5 text-[12px] font-medium"
                  style={{
                    background: 'var(--sb-blue-soft)',
                    borderColor: 'var(--sb-blue)',
                    color: 'var(--sb-blue)',
                  }}
                >
                  You are sharing your screen
                </div>
              )}

              {rtc.layoutMode === 'floating' ? (
                <div
                  className="rounded-[10px] border px-3 py-4 text-center text-[12.5px]"
                  style={{ background: 'var(--sb-surface-subtle)', borderColor: 'var(--sb-line)', color: 'var(--sb-mute)' }}
                >
                  Call bubbles are floating over the canvas. Click <b>Grid</b> to dock them back here.
                </div>
              ) : (
                <div
                  className={`grid grid-cols-2 gap-1.5 ${
                    rtc.layoutMode === 'speaker' ? 'sb-tiles-speaker' : ''
                  }`}
                >
                  {rtc.participants.map((p) => (
                    <VideoMediaTile key={p.peerId} participant={p} size="panel" />
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  className={`sb-btn px-2.5 py-1.5 text-[12.5px] ${!rtc.micOn ? 'sb-btn-danger' : ''}`}
                  onClick={onToggleMic}
                >
                  <SvgIcon paths={rtc.micOn ? TOOL_ICONS.mic : TOOL_ICONS.micOff} size={14} />
                  {rtc.micOn ? 'Mute' : 'Unmute'}
                </button>
                <button
                  type="button"
                  className={`sb-btn px-2.5 py-1.5 text-[12.5px] ${!rtc.camOn ? 'sb-btn-danger' : ''}`}
                  onClick={onToggleCam}
                >
                  <SvgIcon paths={rtc.camOn ? TOOL_ICONS.video : TOOL_ICONS.camOff} size={14} />
                  {rtc.camOn ? 'Stop video' : 'Start video'}
                </button>
                <button
                  type="button"
                  className={`sb-btn px-2.5 py-1.5 text-[12.5px] ${rtc.screenSharing ? 'sb-btn-active' : ''}`}
                  onClick={onToggleShare}
                >
                  <SvgIcon paths={TOOL_ICONS.screen} size={14} />
                  {rtc.screenSharing ? 'Stop sharing' : 'Share screen'}
                </button>
                <button
                  type="button"
                  className={`sb-btn px-2.5 py-1.5 text-[12.5px] ${rtc.handRaised ? 'sb-btn-active' : ''}`}
                  onClick={onToggleHand}
                >
                  <SvgIcon paths={TOOL_ICONS.hand} size={14} />
                  {rtc.handRaised ? 'Lower hand' : 'Raise hand'}
                </button>
                <button type="button" className="sb-btn px-2.5 py-1.5 text-[12.5px]" onClick={onOpenDevices}>
                  Devices
                </button>
                <button
                  type="button"
                  className="sb-btn sb-btn-danger px-2.5 py-1.5 text-[12.5px]"
                  onClick={onLeaveCall}
                >
                  Leave call
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* CHAT TAB */}
      {tab === 'chat' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5">
          <div className="sb-scroll flex flex-1 flex-col gap-2 overflow-y-auto pr-0.5">
            {hasOlderMessages && onLoadOlderMessages && (
              <button
                type="button"
                disabled={loadingMessages}
                onClick={onLoadOlderMessages}
                className="sb-btn mx-auto px-3 py-1 text-[12px]"
              >
                {loadingMessages ? 'Loading...' : 'Load older messages'}
              </button>
            )}
            {messages.length === 0 ? (
              <p className="py-6 text-center text-[13px]" style={{ color: 'var(--sb-mute)' }}>
                {loadingMessages ? 'Loading messages...' : 'No messages yet. Say hello to the room.'}
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className="rounded-[10px] border px-2.5 py-2 text-[13.5px]"
                  style={{
                    background: 'var(--sb-surface-subtle)',
                    borderColor: m.delivery === 'pending' ? '#e08a00' : 'var(--sb-line)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ background: m.senderColor ?? 'var(--sb-blue)' }}
                      />
                      <b className="truncate text-[12.5px]">
                        {m.recipient === 'Everyone'
                          ? m.sender
                          : `${m.sender}, privately to ${m.recipient}`}
                      </b>
                      {m.delivery === 'pending' && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold"
                          style={{
                            background: 'rgba(224, 138, 0, 0.16)',
                            color: '#b45309',
                          }}
                        >
                          Pending
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      className="sb-btn sb-btn-ghost h-5 w-5 shrink-0 p-0 text-xs"
                      onClick={() => onDeleteMessage(m.id)}
                      aria-label="Delete message"
                      title="Delete message"
                    >
                      ×
                    </button>
                  </div>
                  <p className="m-0 mt-1 break-words text-[13.5px] leading-snug">
                    {renderMessageTextWithMentions(m.text)}
                  </p>
                  {m.pin && (
                    <button
                      type="button"
                      className="sb-btn mt-1.5 h-6 gap-1 px-2 text-[11.5px]"
                      onClick={() => onJumpToPin(m)}
                      title="Fly camera to pinned element or view"
                    >
                      <SvgIcon paths={TOOL_ICONS.pin} size={12} />
                      <span>{m.pin.label}</span>
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            className="flex flex-col gap-1.5 border-t pt-2.5"
            style={{ borderColor: 'var(--sb-line)' }}
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              onSendMessage(recipient, draft.trim(), attachPin);
              setDraft('');
              setAttachPin(false);
            }}
          >
            {attachPin && (
              <div
                className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11.5px] font-medium"
                style={{
                  background: 'var(--sb-blue-soft)',
                  borderColor: 'var(--sb-blue)',
                  color: 'var(--sb-blue)',
                }}
              >
                <span className="flex min-w-0 items-center gap-1 truncate">
                  <SvgIcon paths={TOOL_ICONS.pin} size={12} />
                  <span className="truncate">{pinPreviewLabel ?? 'Current camera view'}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setAttachPin(false)}
                  className="shrink-0 cursor-pointer border-0 bg-transparent p-0 text-xs font-bold text-inherit"
                  aria-label="Remove pin"
                >
                  ×
                </button>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <select
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                aria-label="Send to"
                className="sb-input flex-1 py-1.5 text-[12.5px]"
              >
                <option value="Everyone">Everyone</option>
                {nonHostPeers.map((p) => (
                  <option key={p.id} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setAttachPin((v) => !v)}
                className={`sb-btn h-8 px-2 text-[12px] ${attachPin ? 'sb-btn-active' : ''}`}
                title="Attach selected element or current camera view pin"
              >
                <SvgIcon paths={TOOL_ICONS.pin} size={13} />
                Pin
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                required
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Message or @mention..."
                aria-label="Message"
                className="sb-input py-1.5 text-[13.5px]"
              />
              <button type="submit" className="sb-btn sb-btn-primary shrink-0 px-3 py-1.5 font-semibold">
                Send
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PEOPLE TAB */}
      {tab === 'people' && (
        <div className="flex flex-1 flex-col gap-2.5">
          {joinRequests.map((req) => (
            <div key={req.id} className="sb-card flex flex-col gap-2 p-3">
              <b className="text-[14px]">{req.name} wants to join</b>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="sb-btn sb-btn-primary flex-1 py-1 text-[13px]"
                  onClick={() => onAcceptRequest(req)}
                >
                  Accept
                </button>
                <button
                  type="button"
                  className="sb-btn flex-1 py-1 text-[13px]"
                  onClick={() => onRejectRequest(req.id)}
                >
                  Reject
                </button>
              </div>
            </div>
          ))}

          <div className="flex flex-col gap-1.5">
            {participants.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-2 rounded-[10px] border px-3 py-2"
                style={{
                  background: 'var(--sb-surface-subtle)',
                  borderColor: 'var(--sb-line)',
                }}
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: 'var(--sb-green)' }} />
                <span className="flex-1 truncate text-[13.5px] font-medium">{p.name}</span>
                {!p.isHost && (
                  <button
                    type="button"
                    className="sb-btn sb-btn-ghost sb-btn-danger h-7 px-2 text-[12px]"
                    onClick={() => onRemoveParticipant(p.id)}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
}
