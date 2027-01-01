import type {
  AuthSessionPort,
  RoomDirectoryPort,
  RoomStarterKind,
  RoomSummary,
  UserProfile,
} from '../ports/appPorts';

const USER_KEY = 'syncboard:user:v2';
const ROOMS_KEY = 'syncboard:rooms:v2';

export function generateRoomCode(): string {
  const token = Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, 'X');
  return `SYNC-${token}`;
}

function defaultRooms(): RoomSummary[] {
  const now = Date.now();
  return [
    {
      id: 'board-SYNC-3KQ8M',
      code: 'SYNC-3KQ8M',
      title: 'Distributed Rate Limiter Architecture',
      participantCount: 3,
      starter: 'rate-limiter',
      updatedAt: now - 60_000,
    },
    {
      id: 'board-SYNC-4PL8B',
      code: 'SYNC-4PL8B',
      title: 'Product Launch Brainstorm',
      participantCount: 2,
      starter: 'brainstorm',
      updatedAt: now - 1_800_000,
    },
    {
      id: 'board-SYNC-9CH0S',
      code: 'SYNC-9CH0S',
      title: 'Blank Chaos Playground',
      participantCount: 1,
      starter: 'blank',
      updatedAt: now - 3_600_000,
    },
  ];
}

export class LocalAuthSessionAdapter implements AuthSessionPort {
  getCurrentUser(): UserProfile | null {
    try {
      const raw = window.localStorage.getItem(USER_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as UserProfile;
    } catch {
      return null;
    }
  }

  signIn(email: string, _password: string): UserProfile {
    const cleanEmail = email.trim().toLowerCase();
    const derivedName = cleanEmail.split('@')[0]?.replace(/[._-]+/g, ' ') ?? 'Alex';
    const capitalized = derivedName.replace(/\b\w/g, (ch) => ch.toUpperCase());
    const user: UserProfile = {
      id: `user-${cleanEmail}`,
      fullName: capitalized || 'Aman Sharma',
      email: cleanEmail,
      isGuest: false,
    };
    this.save(user);
    return user;
  }

  register(fullName: string, email: string, _password: string): UserProfile {
    const user: UserProfile = {
      id: `user-${Date.now().toString(36)}`,
      fullName: fullName.trim() || 'Aman Sharma',
      email: email.trim().toLowerCase(),
      isGuest: false,
    };
    this.save(user);
    return user;
  }

  continueAsGuest(): UserProfile {
    const user: UserProfile = {
      id: `guest-${Math.random().toString(36).slice(2, 7)}`,
      fullName: 'Guest Designer',
      email: 'guest@syncboard.local',
      isGuest: true,
    };
    this.save(user);
    return user;
  }

  signOut(): void {
    try {
      window.localStorage.removeItem(USER_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  private save(user: UserProfile): void {
    try {
      window.localStorage.setItem(USER_KEY, JSON.stringify(user));
    } catch {
      // Ignore storage errors.
    }
  }
}

export class LocalRoomDirectoryAdapter implements RoomDirectoryPort {
  listRooms(): RoomSummary[] {
    try {
      const raw = window.localStorage.getItem(ROOMS_KEY);
      if (!raw) {
        const seeded = defaultRooms();
        this.save(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw) as RoomSummary[];
      if (!Array.isArray(parsed)) return defaultRooms();
      return parsed;
    } catch {
      return defaultRooms();
    }
  }

  createRoom(title: string, starter: RoomStarterKind = 'blank'): RoomSummary {
    const rooms = this.listRooms();
    const room: RoomSummary = {
      id: `room-${Date.now().toString(36)}`,
      code: generateRoomCode(),
      title: title.trim() || 'Untitled room',
      participantCount: 1,
      starter,
      updatedAt: Date.now(),
    };
    this.save([room, ...rooms]);
    return room;
  }

  findByCode(code: string): RoomSummary | null {
    const normalized = code.trim().toUpperCase();
    return this.listRooms().find((r) => r.code.toUpperCase() === normalized) ?? null;
  }

  renameRoom(code: string, title: string): void {
    const normalized = code.trim().toUpperCase();
    const next = this.listRooms().map((r) =>
      r.code.toUpperCase() === normalized
        ? { ...r, title: title.trim() || r.title, updatedAt: Date.now() }
        : r,
    );
    this.save(next);
  }

  deleteRoom(code: string): void {
    const normalized = code.trim().toUpperCase();
    const next = this.listRooms().filter((r) => r.code.toUpperCase() !== normalized);
    this.save(next);
    try {
      window.localStorage.removeItem(`syncboard:room-draft:v2:${normalized}`);
    } catch {
      // Ignore storage errors.
    }
  }

  private save(rooms: RoomSummary[]): void {
    try {
      window.localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms));
    } catch {
      // Ignore storage errors.
    }
  }
}
