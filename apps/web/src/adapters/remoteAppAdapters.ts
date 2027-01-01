import type {
  AuthSessionPort,
  BoardVisibility,
  RoomDirectoryPort,
  RoomStarterKind,
  RoomSummary,
  UserProfile,
} from '../ports/appPorts';
import { resolveApiUrl } from '../config/endpoints';
import { LocalAuthSessionAdapter, LocalRoomDirectoryAdapter } from './localAppAdapters';

const TOKEN_KEY = 'syncboard:access-token:v3';
const API_BASE = resolveApiUrl('');

export class HybridAuthSessionAdapter implements AuthSessionPort {
  private readonly fallback = new LocalAuthSessionAdapter();
  private accessToken: string | null = null;

  constructor() {
    try {
      this.accessToken = window.localStorage.getItem(TOKEN_KEY);
    } catch {
      this.accessToken = null;
    }
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  getCurrentUser(): UserProfile | null {
    return this.fallback.getCurrentUser();
  }

  signIn(email: string, password: string): UserProfile {
    const localUser = this.fallback.signIn(email, password);
    void this.remoteAuth('/auth/login', { email, password });
    return localUser;
  }

  register(fullName: string, email: string, password: string): UserProfile {
    const localUser = this.fallback.register(fullName, email, password);
    void this.remoteAuth('/auth/register', { fullName, email, password });
    return localUser;
  }

  continueAsGuest(): UserProfile {
    const localUser = this.fallback.continueAsGuest();
    void this.remoteAuth('/auth/guest', { displayName: localUser.fullName });
    return localUser;
  }

  async ensureServerToken(): Promise<string | null> {
    if (this.accessToken) return this.accessToken;
    const refreshed = await this.tryRefresh();
    if (refreshed) return refreshed;
    return this.remoteAuth('/auth/guest', {
      displayName: this.getCurrentUser()?.fullName,
    });
  }

  async signInRemote(email: string, password: string): Promise<UserProfile> {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message ?? 'Invalid email or password');
    }
    const data = (await res.json()) as { accessToken: string; user: UserProfile };
    this.saveToken(data.accessToken);
    window.localStorage.setItem('syncboard:user:v2', JSON.stringify(data.user));
    return data.user;
  }

  async registerRemote(fullName: string, email: string, password: string): Promise<UserProfile> {
    const res = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ fullName, email, password }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(data.message ?? 'Registration failed');
    }
    const data = (await res.json()) as { accessToken: string; user: UserProfile };
    this.saveToken(data.accessToken);
    window.localStorage.setItem('syncboard:user:v2', JSON.stringify(data.user));
    return data.user;
  }

  signOut(): void {
    this.saveToken(null);
    this.fallback.signOut();
    void fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include' }).catch(
      () => undefined,
    );
  }

  private async tryRefresh(): Promise<string | null> {
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { accessToken?: string };
      if (data.accessToken) {
        this.saveToken(data.accessToken);
        return data.accessToken;
      }
      return null;
    } catch {
      return null;
    }
  }

  private async remoteAuth(path: string, body: Record<string, unknown>): Promise<string | null> {
    try {
      const res = await fetch(`${API_BASE}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { accessToken?: string; user?: UserProfile };
      if (data.accessToken) this.saveToken(data.accessToken);
      if (data.user) {
        window.localStorage.setItem('syncboard:user:v2', JSON.stringify(data.user));
      }
      return data.accessToken ?? null;
    } catch {
      return null;
    }
  }

  private saveToken(token: string | null): void {
    this.accessToken = token;
    try {
      if (token) window.localStorage.setItem(TOKEN_KEY, token);
      else window.localStorage.removeItem(TOKEN_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
}

export class HybridRoomDirectoryAdapter implements RoomDirectoryPort {
  private readonly fallback = new LocalRoomDirectoryAdapter();
  private readonly auth: HybridAuthSessionAdapter;

  constructor(auth: HybridAuthSessionAdapter) {
    this.auth = auth;
  }

  private authHeaders(): HeadersInit {
    const token = this.auth.getAccessToken();
    return token
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }
      : { 'Content-Type': 'application/json' };
  }

  listRooms(): RoomSummary[] {
    return this.fallback.listRooms();
  }

  async syncRoomsFromServer(): Promise<RoomSummary[]> {
    try {
      const res = await fetch(`${API_BASE}/boards`, {
        headers: this.authHeaders(),
        credentials: 'include',
      });
      if (!res.ok) return this.listRooms();
      const data = (await res.json()) as { boards?: RoomSummary[] };
      if (Array.isArray(data.boards) && data.boards.length > 0) {
        window.localStorage.setItem('syncboard:rooms:v2', JSON.stringify(data.boards));
        return data.boards;
      }
      return this.listRooms();
    } catch {
      return this.listRooms();
    }
  }

  createRoom(title: string, starter: RoomStarterKind = 'blank'): RoomSummary {
    return this.fallback.createRoom(title, starter);
  }

  async createRoomRemote(
    title: string,
    starter: RoomStarterKind = 'blank',
    visibility: BoardVisibility = 'PUBLIC_EDIT',
  ): Promise<RoomSummary> {
    try {
      await this.auth.ensureServerToken();
      const res = await fetch(`${API_BASE}/boards`, {
        method: 'POST',
        headers: this.authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ title, starter, visibility }),
      });
      if (!res.ok) return this.fallback.createRoom(title, starter);
      const data = (await res.json()) as { board: RoomSummary };
      const existing = this.listRooms().filter((r) => r.code !== data.board.code);
      window.localStorage.setItem('syncboard:rooms:v2', JSON.stringify([data.board, ...existing]));
      return data.board;
    } catch {
      return this.fallback.createRoom(title, starter);
    }
  }

  async updateVisibility(code: string, visibility: BoardVisibility): Promise<boolean> {
    try {
      const res = await fetch(`${API_BASE}/boards/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        headers: this.authHeaders(),
        credentials: 'include',
        body: JSON.stringify({ visibility }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  findByCode(code: string): RoomSummary | null {
    return this.fallback.findByCode(code);
  }

  renameRoom(code: string, title: string): void {
    this.fallback.renameRoom(code, title);
    void fetch(`${API_BASE}/boards/${encodeURIComponent(code)}`, {
      method: 'PATCH',
      headers: this.authHeaders(),
      credentials: 'include',
      body: JSON.stringify({ title }),
    }).catch(() => undefined);
  }

  deleteRoom(code: string): void {
    this.fallback.deleteRoom(code);
    void fetch(`${API_BASE}/boards/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: this.authHeaders(),
      credentials: 'include',
    }).catch(() => undefined);
  }
}
