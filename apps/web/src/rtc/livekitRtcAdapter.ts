import {
  Room,
  RoomEvent,
  Track,
  type LocalTrackPublication,
  type Participant as LkParticipant,
  type RemoteParticipant,
} from 'livekit-client';
import { resolveApiUrl } from '../config/endpoints';
import type { BoardSyncPort } from '../ports/boardSyncPort';
import type {
  RoomRtcPort,
  RoomRtcSnapshot,
  RtcDevicesState,
  RtcLayoutMode,
  RtcNetworkTelemetry,
  RtcParticipantView,
} from '../ports/rtcPort';
import {
  applySenderBitrateCap,
  CAMERA_MAX_BITRATE_BPS,
  MAX_VIDEO_PARTICIPANTS,
  SCREEN_MAX_BITRATE_BPS,
} from './mediaCaps';
import { extractRtcStatsSummary, type RtcStatsTotals } from './networkStats';
import { LocalSpeakerDetector } from './speakerDetector';

interface CallPeerWire {
  peerId: string;
  userId: string;
  displayName: string;
  color: string;
  muted: boolean;
  cameraOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  isSpeaking: boolean;
  joinedAt?: string;
}

interface RtcSessionResponse {
  mode: 'livekit' | 'signaling-only';
  url: string | null;
  token: string | null;
  roomName: string;
  participant: {
    identity: string;
    userId: string;
    name: string;
    color: string;
  };
  maxParticipants: number;
  mediaLimits: {
    maxWidth: number;
    maxHeight: number;
    maxFrameRate: number;
    cameraMaxBitrateBps: number;
    screenMaxBitrateBps: number;
  };
}

export interface LiveKitRtcAdapterOptions {
  roomCode: string;
  displayName: string;
  syncPort: BoardSyncPort;
  getToken: () => string | null;
  onToast?: (msg: string) => void;
  fetchFn?: typeof fetch;
}

function emptyDevices(): RtcDevicesState {
  return {
    cameras: [],
    microphones: [],
    speakers: [],
    selectedCameraId: '',
    selectedMicId: '',
    selectedSpeakerId: '',
  };
}

function extractPeerIdFromIdentity(identity: string): string {
  const idx = identity.lastIndexOf(':');
  return idx >= 0 ? identity.slice(idx + 1) : identity;
}

function parseParticipantColor(participant: LkParticipant): string {
  try {
    if (participant.metadata) {
      const meta = JSON.parse(participant.metadata) as { color?: unknown };
      if (typeof meta.color === 'string' && meta.color) return meta.color;
    }
  } catch {
    // Ignore malformed metadata
  }
  return '#4438d6';
}

/**
 * LiveKit SFU + TURN adapter implementing RoomRtcPort.
 * - Strictly opt-in: constructor and start() touch ZERO camera/mic/WebRTC APIs.
 * - Merges LiveKit media tracks with BoardSyncPort RTC_EVENT signaling state
 *   (hand raises, speaking glow, call occupancy count, and graceful fallback
 *   when no physical camera/mic exists or LiveKit env vars are unconfigured).
 */
export class LiveKitRtcAdapter implements RoomRtcPort {
  private readonly roomCode: string;
  private readonly displayName: string;
  private readonly syncPort: BoardSyncPort;
  private readonly getToken: () => string | null;
  private readonly onToast?: (msg: string) => void;
  private readonly fetchFn: typeof fetch;

  private readonly listeners = new Set<(snap: RoomRtcSnapshot) => void>();
  private readonly signalPeers = new Map<string, CallPeerWire>();
  private readonly speakerDetector = new LocalSpeakerDetector((speaking) => {
    this.localSpeaking = speaking;
    this.syncPort.sendPacket?.({ type: 'RTC_EVENT', event: 'ACTIVE_SPEAKER', speaking });
    this.emit();
  });

  private room: Room | null = null;
  private localStreamFallback: MediaStream | null = null;
  private localScreenFallback: MediaStream | null = null;
  private unsubPackets: (() => void) | null = null;
  private statsTimer: ReturnType<typeof setInterval> | null = null;
  private prevStatsTotals: RtcStatsTotals = { received: 0, lost: 0 };

  private selfPeerId: string | null = null;
  private localUserId = 'local';
  private localColor = '#4438d6';
  private localSpeaking = false;
  private activeSpeakerIds = new Set<string>();

  private status: RoomRtcSnapshot['status'] = 'idle';
  private mode: RoomRtcSnapshot['mode'] = 'livekit';
  private error: string | null = null;
  private micOn = false;
  private camOn = false;
  private screenSharing = false;
  private handRaised = false;
  private layoutMode: RtcLayoutMode = 'grid';
  private stageCollapsed = false;
  private devices: RtcDevicesState = emptyDevices();
  private telemetry: RtcNetworkTelemetry = {
    rttMs: null,
    packetLossPct: 0,
    path: 'Direct',
    participantCount: 0,
    maxParticipants: MAX_VIDEO_PARTICIPANTS,
  };

  private snapshot: RoomRtcSnapshot;

  constructor(options: LiveKitRtcAdapterOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.displayName = options.displayName.trim() || 'Guest';
    this.syncPort = options.syncPort;
    this.getToken = options.getToken;
    this.onToast = options.onToast;
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
    this.snapshot = this.buildSnapshot();
  }

  start(): void {
    if (this.unsubPackets) return;
    this.selfPeerId = this.syncPort.getSelfPeerId?.() ?? this.selfPeerId;
    this.unsubPackets =
      this.syncPort.subscribePackets?.((msg) => {
        this.handlePacket(msg);
      }) ?? null;
  }

  stop(): void {
    this.unsubPackets?.();
    this.unsubPackets = null;
    void this.teardownCall(false);
  }

  getSnapshot(): RoomRtcSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snap: RoomRtcSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async joinCall(): Promise<void> {
    if (this.status === 'joining' || this.status === 'connected') return;
    this.status = 'joining';
    this.error = null;
    this.selfPeerId = this.syncPort.getSelfPeerId?.() ?? this.selfPeerId;
    this.emit();

    let session: RtcSessionResponse;
    try {
      const token = this.getToken();
      const headers: HeadersInit = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await this.fetchFn(
        resolveApiUrl(`/boards/${encodeURIComponent(this.roomCode)}/rtc/session`),
        {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            displayName: this.displayName,
            peerId: this.selfPeerId ?? undefined,
          }),
        },
      );

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
        const message = errBody.message ?? `Could not join call (${res.status})`;
        this.status = 'error';
        this.error = message;
        this.onToast?.(message);
        this.emit();
        return;
      }

      session = (await res.json()) as RtcSessionResponse;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach RTC session broker';
      this.status = 'error';
      this.error = message;
      this.onToast?.(message);
      this.emit();
      return;
    }

    this.mode = session.mode;
    this.localUserId = session.participant.userId;
    this.localColor = session.participant.color;
    this.telemetry = {
      ...this.telemetry,
      maxParticipants: session.maxParticipants || MAX_VIDEO_PARTICIPANTS,
    };

    if (session.mode === 'livekit' && session.url && session.token) {
      try {
        await this.connectLiveKit(session);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'LiveKit connection failed';
        this.status = 'error';
        this.error = message;
        this.onToast?.(message);
        await this.teardownCall(false);
        this.status = 'error';
        this.error = message;
        this.emit();
        return;
      }
    } else {
      await this.startFallbackMedia();
    }

    this.status = 'connected';
    this.error = null;
    this.stageCollapsed = false;
    this.syncPort.sendPacket?.({
      type: 'RTC_EVENT',
      event: 'CALL_JOINED',
      displayName: this.displayName,
      muted: !this.micOn,
      cameraOff: !this.camOn,
    });

    await this.refreshDevices();
    this.startTelemetryPoller();
    this.emit();
  }

  async leaveCall(): Promise<void> {
    await this.teardownCall(true);
    this.emit();
  }

  async toggleMic(): Promise<void> {
    if (this.status !== 'connected') return;
    const next = !this.micOn;
    if (this.room) {
      try {
        await this.room.localParticipant.setMicrophoneEnabled(next);
        this.micOn = next;
        this.syncLocalSpeakerDetector();
        this.syncPort.sendPacket?.({
          type: 'RTC_EVENT',
          event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
          track: 'audio',
        });
      } catch {
        this.micOn = false;
        this.onToast?.('Microphone unavailable or permission denied');
      }
    } else if (this.localStreamFallback) {
      for (const track of this.localStreamFallback.getAudioTracks()) {
        track.enabled = next;
      }
      this.micOn = next;
      this.syncPort.sendPacket?.({
        type: 'RTC_EVENT',
        event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
        track: 'audio',
      });
    } else {
      this.micOn = next;
      this.syncPort.sendPacket?.({
        type: 'RTC_EVENT',
        event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
        track: 'audio',
      });
    }
    this.emit();
  }

  async toggleCam(): Promise<void> {
    if (this.status !== 'connected') return;
    const next = !this.camOn;
    if (this.room) {
      try {
        const pub = await this.room.localParticipant.setCameraEnabled(next);
        this.camOn = next;
        if (next && pub) {
          void this.applyPublicationCap(pub, CAMERA_MAX_BITRATE_BPS, 24);
        }
        this.syncPort.sendPacket?.({
          type: 'RTC_EVENT',
          event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
          track: 'video',
        });
      } catch {
        this.camOn = false;
        this.onToast?.('Camera unavailable or permission denied');
      }
    } else if (this.localStreamFallback) {
      for (const track of this.localStreamFallback.getVideoTracks()) {
        track.enabled = next;
      }
      this.camOn = next;
      this.syncPort.sendPacket?.({
        type: 'RTC_EVENT',
        event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
        track: 'video',
      });
    } else {
      this.camOn = next;
      this.syncPort.sendPacket?.({
        type: 'RTC_EVENT',
        event: next ? 'TRACK_PUBLISHED' : 'TRACK_UNPUBLISHED',
        track: 'video',
      });
    }
    this.emit();
  }

  async toggleScreenShare(): Promise<void> {
    if (this.status !== 'connected') return;
    const next = !this.screenSharing;

    if (this.room) {
      try {
        const pub = await this.room.localParticipant.setScreenShareEnabled(next, {
          resolution: { width: 1280, height: 720, frameRate: 15 },
          audio: false,
        });
        this.screenSharing = next;
        if (next) {
          this.stageCollapsed = false;
          if (pub) {
            void this.applyPublicationCap(pub, SCREEN_MAX_BITRATE_BPS, 15);
            const mediaTrack = pub.track?.mediaStreamTrack;
            mediaTrack?.addEventListener('ended', () => {
              if (this.screenSharing) {
                this.screenSharing = false;
                this.syncPort.sendPacket?.({
                  type: 'RTC_EVENT',
                  event: 'SCREEN_SHARE_STOPPED',
                });
                this.emit();
              }
            });
          }
        }
        this.syncPort.sendPacket?.({
          type: 'RTC_EVENT',
          event: next ? 'SCREEN_SHARE_STARTED' : 'SCREEN_SHARE_STOPPED',
        });
      } catch {
        this.screenSharing = false;
        this.onToast?.('Screen sharing cancelled or unavailable');
      }
      this.emit();
      return;
    }

    if (next) {
      try {
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 15 } },
          audio: false,
        });
        this.localScreenFallback = stream;
        this.screenSharing = true;
        this.stageCollapsed = false;
        stream.getVideoTracks()[0]?.addEventListener('ended', () => {
          this.localScreenFallback = null;
          this.screenSharing = false;
          this.syncPort.sendPacket?.({ type: 'RTC_EVENT', event: 'SCREEN_SHARE_STOPPED' });
          this.emit();
        });
        this.syncPort.sendPacket?.({ type: 'RTC_EVENT', event: 'SCREEN_SHARE_STARTED' });
      } catch {
        this.onToast?.('Screen sharing cancelled or unavailable');
      }
    } else {
      this.localScreenFallback?.getTracks().forEach((t) => t.stop());
      this.localScreenFallback = null;
      this.screenSharing = false;
      this.syncPort.sendPacket?.({ type: 'RTC_EVENT', event: 'SCREEN_SHARE_STOPPED' });
    }
    this.emit();
  }

  toggleHandRaise(): void {
    if (this.status !== 'connected') return;
    this.handRaised = !this.handRaised;
    this.syncPort.sendPacket?.({
      type: 'RTC_EVENT',
      event: 'HAND_RAISED',
      raised: this.handRaised,
    });
    this.emit();
  }

  setLayoutMode(mode: RtcLayoutMode): void {
    this.layoutMode = mode;
    this.emit();
  }

  setStageCollapsed(collapsed: boolean): void {
    this.stageCollapsed = collapsed;
    this.emit();
  }

  async refreshDevices(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      return;
    }
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cameras = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
      const microphones = list
        .filter((d) => d.kind === 'audioinput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
      const speakers = list
        .filter((d) => d.kind === 'audiooutput')
        .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Speaker ${i + 1}` }));

      this.devices = {
        cameras,
        microphones,
        speakers,
        selectedCameraId: this.devices.selectedCameraId || cameras[0]?.deviceId || '',
        selectedMicId: this.devices.selectedMicId || microphones[0]?.deviceId || '',
        selectedSpeakerId: this.devices.selectedSpeakerId || speakers[0]?.deviceId || '',
      };
      this.emit();
    } catch {
      // Ignore device enumeration errors
    }
  }

  async selectDevice(kind: 'camera' | 'microphone' | 'speaker', deviceId: string): Promise<void> {
    if (kind === 'camera') {
      this.devices = { ...this.devices, selectedCameraId: deviceId };
      if (this.room && deviceId) {
        await this.room.switchActiveDevice('videoinput', deviceId).catch(() => {});
      }
    } else if (kind === 'microphone') {
      this.devices = { ...this.devices, selectedMicId: deviceId };
      if (this.room && deviceId) {
        await this.room.switchActiveDevice('audioinput', deviceId).catch(() => {});
      }
    } else {
      this.devices = { ...this.devices, selectedSpeakerId: deviceId };
      if (this.room && deviceId) {
        await this.room.switchActiveDevice('audiooutput', deviceId).catch(() => {});
      }
    }
    this.emit();
  }

  private async connectLiveKit(session: RtcSessionResponse): Promise<void> {
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: {
          width: session.mediaLimits.maxWidth,
          height: session.mediaLimits.maxHeight,
          frameRate: session.mediaLimits.maxFrameRate,
        },
      },
      publishDefaults: {
        simulcast: true,
        videoEncoding: {
          maxBitrate: session.mediaLimits.cameraMaxBitrateBps,
          maxFramerate: session.mediaLimits.maxFrameRate,
        },
        screenShareEncoding: {
          maxBitrate: session.mediaLimits.screenMaxBitrateBps,
          maxFramerate: 15,
        },
      },
    });

    const onRoomStateChanged = () => {
      this.emit();
    };

    room
      .on(RoomEvent.ParticipantConnected, onRoomStateChanged)
      .on(RoomEvent.ParticipantDisconnected, onRoomStateChanged)
      .on(RoomEvent.TrackSubscribed, onRoomStateChanged)
      .on(RoomEvent.TrackUnsubscribed, onRoomStateChanged)
      .on(RoomEvent.TrackMuted, onRoomStateChanged)
      .on(RoomEvent.TrackUnmuted, onRoomStateChanged)
      .on(RoomEvent.LocalTrackPublished, (pub) => {
        if (pub.source === Track.Source.Camera) {
          void this.applyPublicationCap(pub, session.mediaLimits.cameraMaxBitrateBps, 24);
        } else if (pub.source === Track.Source.ScreenShare) {
          void this.applyPublicationCap(pub, session.mediaLimits.screenMaxBitrateBps, 15);
        } else if (pub.source === Track.Source.Microphone) {
          this.syncLocalSpeakerDetector();
        }
        this.emit();
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (pub.source === Track.Source.Microphone) {
          this.speakerDetector.stop();
        }
        this.emit();
      })
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        this.activeSpeakerIds = new Set(speakers.map((s) => s.identity));
        this.emit();
      })
      .on(RoomEvent.Disconnected, () => {
        if (this.status === 'connected') {
          this.onToast?.('Disconnected from video call');
          void this.teardownCall(false).then(() => this.emit());
        }
      });

    await room.connect(session.url!, session.token!);
    this.room = room;

    // Independent graceful device enablement so headless/no-cam machines still stay connected.
    let missingDevices = 0;
    try {
      await room.localParticipant.setMicrophoneEnabled(true);
      this.micOn = true;
      this.syncLocalSpeakerDetector();
    } catch {
      this.micOn = false;
      missingDevices += 1;
    }

    try {
      const camPub = await room.localParticipant.setCameraEnabled(true);
      this.camOn = true;
      if (camPub) {
        void this.applyPublicationCap(camPub, session.mediaLimits.cameraMaxBitrateBps, 24);
      }
    } catch {
      this.camOn = false;
      missingDevices += 1;
    }

    if (missingDevices === 2) {
      this.onToast?.('Joined call muted (no camera/mic detected)');
    } else if (missingDevices === 1) {
      this.onToast?.(this.micOn ? 'Joined with mic only (no camera detected)' : 'Joined with camera only (no mic detected)');
    }
  }

  private async startFallbackMedia(): Promise<void> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.micOn = false;
      this.camOn = false;
      return;
    }
    try {
      this.localStreamFallback = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { max: 1280 }, height: { max: 720 }, frameRate: { max: 24 } },
      });
      this.micOn = true;
      this.camOn = true;
      this.speakerDetector.start(this.localStreamFallback.getAudioTracks()[0]);
    } catch {
      this.micOn = false;
      this.camOn = false;
      this.onToast?.('Joined call muted (no camera/mic detected)');
    }
  }

  private async applyPublicationCap(
    pub: LocalTrackPublication,
    maxBitrateBps: number,
    maxFramerate: number,
  ): Promise<void> {
    const trackObj = pub.track as { sender?: RTCRtpSender } | undefined;
    await applySenderBitrateCap(trackObj?.sender, maxBitrateBps, maxFramerate);
  }

  private syncLocalSpeakerDetector(): void {
    if (!this.room || !this.micOn) {
      this.speakerDetector.stop();
      return;
    }
    const micPub = this.room.localParticipant.getTrackPublication(Track.Source.Microphone);
    const mediaTrack = micPub?.track?.mediaStreamTrack;
    this.speakerDetector.start(mediaTrack);
  }

  private handlePacket(msg: Record<string, unknown>): void {
    const type = msg['type'];
    if (type === 'SYNC_WELCOME') {
      if (typeof msg['peerId'] === 'string') {
        this.selfPeerId = msg['peerId'];
      }
      this.replaceSignalPeers(msg['callPeers']);
      if (this.status === 'connected') {
        this.syncPort.sendPacket?.({
          type: 'RTC_EVENT',
          event: 'CALL_JOINED',
          displayName: this.displayName,
          muted: !this.micOn,
          cameraOff: !this.camOn,
        });
      }
      this.emit();
      return;
    }

    if (type === 'RTC_EVENT') {
      if (!this.selfPeerId) {
        this.selfPeerId = this.syncPort.getSelfPeerId?.() ?? null;
      }
      this.replaceSignalPeers(msg['callPeers']);
      this.emit();
    }
  }

  private replaceSignalPeers(raw: unknown): void {
    this.signalPeers.clear();
    if (!Array.isArray(raw)) return;
    for (const item of raw) {
      const p = item as CallPeerWire;
      if (p && typeof p.peerId === 'string') {
        this.signalPeers.set(p.peerId, p);
      }
    }
  }

  private startTelemetryPoller(): void {
    this.stopTelemetryPoller();
    void this.pollTelemetry();
    this.statsTimer = globalThis.setInterval(() => {
      void this.pollTelemetry();
    }, 2_000);
  }

  private stopTelemetryPoller(): void {
    if (this.statsTimer !== null) {
      globalThis.clearInterval(this.statsTimer);
      this.statsTimer = null;
    }
    this.prevStatsTotals = { received: 0, lost: 0 };
  }

  private async pollTelemetry(): Promise<void> {
    if (this.status !== 'connected') return;

    const reports: Iterable<Record<string, unknown>>[] = [];
    if (this.room) {
      const engine = (this.room as unknown as {
        engine?: {
          pcManager?: {
            publisher?: { getStats?: () => Promise<RTCStatsReport> };
            subscriber?: { getStats?: () => Promise<RTCStatsReport> };
          };
        };
      }).engine;

      const targets = [engine?.pcManager?.publisher, engine?.pcManager?.subscriber];
      for (const pc of targets) {
        if (typeof pc?.getStats !== 'function') continue;
        try {
          const report = await pc.getStats();
          reports.push(report.values() as unknown as Iterable<Record<string, unknown>>);
        } catch {
          // Ignore transient stats errors
        }
      }
    }

    const summary = extractRtcStatsSummary(reports, this.prevStatsTotals);
    this.prevStatsTotals = summary.nextTotals;

    let rttMs = summary.rttMs;
    if (rttMs === null) {
      try {
        const t0 = performance.now();
        await this.fetchFn(resolveApiUrl('/health'), { cache: 'no-store' });
        rttMs = Math.max(1, Math.round(performance.now() - t0));
      } catch {
        rttMs = null;
      }
    }

    this.telemetry = {
      rttMs,
      packetLossPct: summary.packetLossPct,
      path: summary.path,
      participantCount: this.buildParticipants().length,
      maxParticipants: this.telemetry.maxParticipants,
    };
    this.emit();
  }

  private async teardownCall(sendLeaveEvent: boolean): Promise<void> {
    if (sendLeaveEvent) {
      this.syncPort.sendPacket?.({ type: 'RTC_EVENT', event: 'CALL_LEFT' });
    }
    this.stopTelemetryPoller();
    this.speakerDetector.stop();
    this.activeSpeakerIds.clear();
    this.localSpeaking = false;

    if (this.localStreamFallback) {
      this.localStreamFallback.getTracks().forEach((t) => t.stop());
      this.localStreamFallback = null;
    }
    if (this.localScreenFallback) {
      this.localScreenFallback.getTracks().forEach((t) => t.stop());
      this.localScreenFallback = null;
    }
    if (this.room) {
      const oldRoom = this.room;
      this.room = null;
      oldRoom.removeAllListeners();
      await oldRoom.disconnect().catch(() => {});
    }

    this.status = 'idle';
    this.micOn = false;
    this.camOn = false;
    this.screenSharing = false;
    this.handRaised = false;
    this.stageCollapsed = false;
    this.telemetry = {
      ...this.telemetry,
      rttMs: null,
      packetLossPct: 0,
      path: 'Direct',
      participantCount: 0,
    };
  }

  private buildParticipants(): RtcParticipantView[] {
    if (this.status !== 'connected') return [];
    const views = new Map<string, RtcParticipantView>();

    const localPeerKey = this.selfPeerId ?? 'local';
    let localCamStream: MediaStream | null = null;
    let localScreenStream: MediaStream | null = null;

    if (this.room) {
      const lp = this.room.localParticipant;
      const camTrack = lp.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack;
      if (camTrack && this.camOn) localCamStream = new MediaStream([camTrack]);
      const screenTrack = lp.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack;
      if (screenTrack && this.screenSharing) localScreenStream = new MediaStream([screenTrack]);
    } else if (this.localStreamFallback) {
      const vTracks = this.localStreamFallback.getVideoTracks();
      if (vTracks.length > 0 && this.camOn) localCamStream = new MediaStream(vTracks);
      if (this.localScreenFallback) localScreenStream = this.localScreenFallback;
    }

    views.set(localPeerKey, {
      id: this.localUserId,
      peerId: localPeerKey,
      name: this.displayName,
      color: this.localColor,
      isLocal: true,
      muted: !this.micOn,
      cameraOff: !this.camOn || !localCamStream,
      screenSharing: this.screenSharing,
      handRaised: this.handRaised,
      isSpeaking:
        this.localSpeaking ||
        (this.room ? this.activeSpeakerIds.has(this.room.localParticipant.identity) : false),
      cameraStream: localCamStream,
      screenStream: localScreenStream,
      audioStream: null,
    });

    // Add remote participants from LiveKit room
    if (this.room) {
      const localIdentity = this.room.localParticipant.identity;
      for (const rp of this.room.remoteParticipants.values() as Iterable<RemoteParticipant>) {
        if (rp.identity === localIdentity) continue;
        const peerId = extractPeerIdFromIdentity(rp.identity);
        if (peerId === localPeerKey) continue;
        const sig = this.signalPeers.get(peerId);

        const camPub = rp.getTrackPublication(Track.Source.Camera);
        const camTrack = camPub?.track?.mediaStreamTrack;
        const screenPub = rp.getTrackPublication(Track.Source.ScreenShare);
        const screenTrack = screenPub?.track?.mediaStreamTrack;
        const micPub = rp.getTrackPublication(Track.Source.Microphone);
        const micTrack = micPub?.track?.mediaStreamTrack;

        views.set(peerId, {
          id: rp.identity,
          peerId,
          name: sig?.displayName || rp.name || 'Guest',
          color: sig?.color || parseParticipantColor(rp),
          isLocal: false,
          muted: micPub ? micPub.isMuted : (sig?.muted ?? true),
          cameraOff: !camTrack || (camPub?.isMuted ?? false),
          screenSharing: Boolean(screenTrack) || Boolean(sig?.screenSharing),
          handRaised: Boolean(sig?.handRaised),
          isSpeaking: this.activeSpeakerIds.has(rp.identity) || Boolean(sig?.isSpeaking),
          cameraStream: camTrack && !camPub?.isMuted ? new MediaStream([camTrack]) : null,
          screenStream: screenTrack ? new MediaStream([screenTrack]) : null,
          audioStream: micTrack && !micPub?.isMuted ? new MediaStream([micTrack]) : null,
        });
      }
    }

    // Merge remote peers from signaling table (covers no-cam / signaling-only / initial join)
    for (const sig of this.signalPeers.values()) {
      if (sig.peerId === localPeerKey) continue;
      if (views.has(sig.peerId)) continue;
      views.set(sig.peerId, {
        id: sig.peerId,
        peerId: sig.peerId,
        name: sig.displayName,
        color: sig.color,
        isLocal: false,
        muted: sig.muted,
        cameraOff: true,
        screenSharing: sig.screenSharing,
        handRaised: sig.handRaised,
        isSpeaking: sig.isSpeaking,
        cameraStream: null,
        screenStream: null,
        audioStream: null,
      });
    }

    return Array.from(views.values()).slice(0, MAX_VIDEO_PARTICIPANTS);
  }

  private buildSnapshot(): RoomRtcSnapshot {
    const participants = this.buildParticipants();
    const roomCallCount =
      this.status === 'connected'
        ? Math.max(participants.length, this.signalPeers.size)
        : this.signalPeers.size;
    return {
      status: this.status,
      mode: this.mode,
      error: this.error,
      roomCallCount,
      participants,
      micOn: this.micOn,
      camOn: this.camOn,
      screenSharing: this.screenSharing,
      handRaised: this.handRaised,
      layoutMode: this.layoutMode,
      stageCollapsed: this.stageCollapsed,
      telemetry: {
        ...this.telemetry,
        participantCount: participants.length,
      },
      devices: this.devices,
    };
  }

  private emit(): void {
    this.snapshot = this.buildSnapshot();
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
