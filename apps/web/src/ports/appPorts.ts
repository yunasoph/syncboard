export type AppRoute = 'home' | 'login' | 'register' | 'dash' | 'wait' | 'room';

export type RoomStarterKind = 'rate-limiter' | 'brainstorm' | 'sprint' | 'blank';
export type BoardRole = 'OWNER' | 'EDITOR' | 'VIEWER';
export type BoardVisibility = 'PUBLIC_EDIT' | 'PUBLIC_VIEW' | 'PRIVATE';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  isGuest: boolean;
}

export interface RoomSummary {
  id: string;
  code: string;
  title: string;
  participantCount: number;
  starter: RoomStarterKind;
  updatedAt: number;
}

export interface ViewportPin {
  elementId?: string | null;
  label: string;
  x: number;
  y: number;
  zoom: number;
}

export interface RoomChatMessage {
  id: string;
  senderId?: string;
  sender: string;
  senderColor?: string;
  recipient: string; // 'Everyone' or participant display name
  text: string;
  mentions?: string[];
  delivery?: 'synced' | 'pending';
  createdAt: number;
  pin?: ViewportPin | null;
}

export interface JoinRequest {
  id: string;
  name: string;
}

export interface Participant {
  id: string;
  name: string;
  isHost?: boolean;
  isTalking?: boolean;
  muted?: boolean;
  cameraOff?: boolean;
}

/**
 * Transport-agnostic authentication port.
 * Local browser storage backs Phase 2; Fastify JWT/OAuth replaces it in Phase 3.
 */
export interface AuthSessionPort {
  getCurrentUser(): UserProfile | null;
  signIn(email: string, password: string): UserProfile;
  register(fullName: string, email: string, password: string): UserProfile;
  continueAsGuest(): UserProfile;
  signOut(): void;
}

/**
 * Transport-agnostic room directory port.
 * Local browser storage backs Phase 2; MongoDB REST endpoints replace it in Phase 3.
 */
export interface RoomDirectoryPort {
  listRooms(): RoomSummary[];
  createRoom(title: string, starter?: RoomStarterKind): RoomSummary;
  findByCode(code: string): RoomSummary | null;
  renameRoom(code: string, title: string): void;
  deleteRoom(code: string): void;
}
