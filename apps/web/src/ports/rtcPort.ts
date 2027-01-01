export type RtcLayoutMode = 'grid' | 'speaker' | 'floating';
export type RtcTransportPath = 'Direct' | 'TURN Relay';

export interface RtcNetworkTelemetry {
  rttMs: number | null;
  packetLossPct: number;
  path: RtcTransportPath;
  participantCount: number;
  maxParticipants: number;
}

export interface RtcDeviceOption {
  deviceId: string;
  label: string;
}

export interface RtcDevicesState {
  cameras: RtcDeviceOption[];
  microphones: RtcDeviceOption[];
  speakers: RtcDeviceOption[];
  selectedCameraId: string;
  selectedMicId: string;
  selectedSpeakerId: string;
}

export interface RtcParticipantView {
  id: string;
  peerId: string;
  name: string;
  color: string;
  isLocal: boolean;
  muted: boolean;
  cameraOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  isSpeaking: boolean;
  cameraStream: MediaStream | null;
  screenStream: MediaStream | null;
  audioStream: MediaStream | null;
}

export interface RoomRtcSnapshot {
  status: 'idle' | 'joining' | 'connected' | 'error';
  mode: 'livekit' | 'signaling-only';
  error: string | null;
  roomCallCount: number;
  participants: RtcParticipantView[];
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  layoutMode: RtcLayoutMode;
  stageCollapsed: boolean;
  telemetry: RtcNetworkTelemetry;
  devices: RtcDevicesState;
}

/**
 * Transport-agnostic room conferencing port.
 * UI components stay completely decoupled from LiveKit SDK and WebRTC internals.
 */
export interface RoomRtcPort {
  start(): void;
  stop(): void;
  getSnapshot(): RoomRtcSnapshot;
  subscribe(listener: (snap: RoomRtcSnapshot) => void): () => void;
  joinCall(): Promise<void>;
  leaveCall(): Promise<void>;
  toggleMic(): Promise<void>;
  toggleCam(): Promise<void>;
  toggleScreenShare(): Promise<void>;
  toggleHandRaise(): void;
  setLayoutMode(mode: RtcLayoutMode): void;
  setStageCollapsed(collapsed: boolean): void;
  refreshDevices(): Promise<void>;
  selectDevice(kind: 'camera' | 'microphone' | 'speaker', deviceId: string): Promise<void>;
}
