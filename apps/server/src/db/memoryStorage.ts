import type {
  AiUsageLogDoc,
  BoardDoc,
  BoardOpDoc,
  BoardSnapshotDoc,
  ChatMessageDoc,
  ServerStorage,
  UserDoc,
} from './types.js';

function clone<T>(value: T): T {
  return structuredClone(value);
}

/**
 * In-memory implementation of ServerStorage used for automated tests and local
 * zero-config runs when MongoDB is not configured or reachable.
 */
export class MemoryStorage implements ServerStorage {
  readonly mode = 'memory' as const;

  private readonly users = new Map<string, UserDoc>();
  private readonly usersByEmail = new Map<string, string>();
  private readonly boardsBySlug = new Map<string, BoardDoc>();
  private readonly snapshotsByBoard = new Map<string, BoardSnapshotDoc[]>();
  private readonly opsByBoard = new Map<string, BoardOpDoc[]>();
  private readonly opIdsByBoard = new Map<string, Set<string>>();
  private readonly chatByBoard = new Map<string, ChatMessageDoc[]>();
  private readonly chatIdsByBoard = new Map<string, Set<string>>();
  private readonly aiLogs: AiUsageLogDoc[] = [];

  async init(): Promise<void> {
    // Nothing to initialize.
  }

  async close(): Promise<void> {
    // Nothing to close.
  }

  async ping(): Promise<{ ok: boolean; mode: 'memory'; pingMs: number }> {
    return { ok: true, mode: 'memory', pingMs: 0.1 };
  }

  async findUserByEmail(email: string): Promise<UserDoc | null> {
    const id = this.usersByEmail.get(email.trim().toLowerCase());
    if (!id) return null;
    const u = this.users.get(id);
    return u ? clone(u) : null;
  }

  async findUserById(id: string): Promise<UserDoc | null> {
    const u = this.users.get(id);
    return u ? clone(u) : null;
  }

  async createUser(user: UserDoc): Promise<UserDoc> {
    if (user.email) {
      const normalized = user.email.trim().toLowerCase();
      if (this.usersByEmail.has(normalized)) {
        const err = new Error('Email already exists') as Error & { code?: number };
        err.code = 11000;
        throw err;
      }
      this.usersByEmail.set(normalized, user._id);
      user = { ...user, email: normalized };
    }
    this.users.set(user._id, clone(user));
    return clone(user);
  }

  async listBoardsForUser(userId: string | null): Promise<BoardDoc[]> {
    const result: BoardDoc[] = [];
    for (const board of this.boardsBySlug.values()) {
      const isVisible =
        board.isPublicDemo ||
        board.visibility === 'PUBLIC_EDIT' ||
        board.visibility === 'PUBLIC_VIEW' ||
        (userId !== null &&
          (board.ownerId === userId || board.members.some((m) => m.userId === userId)));
      if (isVisible) result.push(clone(board));
    }
    return result.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  }

  async findBoardBySlug(slug: string): Promise<BoardDoc | null> {
    const board = this.boardsBySlug.get(slug.trim().toUpperCase());
    return board ? clone(board) : null;
  }

  async createBoard(board: BoardDoc): Promise<BoardDoc> {
    const slug = board.slug.trim().toUpperCase();
    if (this.boardsBySlug.has(slug)) {
      const err = new Error('Board slug already exists') as Error & { code?: number };
      err.code = 11000;
      throw err;
    }
    const stored: BoardDoc = { ...clone(board), slug };
    this.boardsBySlug.set(slug, stored);
    return clone(stored);
  }

  async updateBoard(
    slug: string,
    patch: Partial<Omit<BoardDoc, '_id' | 'slug' | 'createdAt'>>,
  ): Promise<BoardDoc | null> {
    const key = slug.trim().toUpperCase();
    const existing = this.boardsBySlug.get(key);
    if (!existing) return null;
    const updated: BoardDoc = {
      ...existing,
      ...clone(patch),
      updatedAt: patch.updatedAt ?? new Date(),
    };
    this.boardsBySlug.set(key, updated);
    return clone(updated);
  }

  async deleteBoard(slug: string): Promise<boolean> {
    const key = slug.trim().toUpperCase();
    const existing = this.boardsBySlug.get(key);
    if (!existing) return false;
    this.boardsBySlug.delete(key);
    this.snapshotsByBoard.delete(existing._id);
    this.opsByBoard.delete(existing._id);
    this.opIdsByBoard.delete(existing._id);
    this.chatByBoard.delete(existing._id);
    this.chatIdsByBoard.delete(existing._id);
    return true;
  }

  async getLatestSnapshot(boardId: string): Promise<BoardSnapshotDoc | null> {
    const list = this.snapshotsByBoard.get(boardId);
    if (!list || list.length === 0) return null;
    const latest = list[list.length - 1]!;
    return clone(latest);
  }

  async insertSnapshot(snapshot: BoardSnapshotDoc): Promise<void> {
    let list = this.snapshotsByBoard.get(snapshot.boardId);
    if (!list) {
      list = [];
      this.snapshotsByBoard.set(snapshot.boardId, list);
    }
    list.push(clone(snapshot));
    list.sort((a, b) => a.seq - b.seq);
  }

  async getOpsAfterSeq(boardId: string, afterSeq: number, limit = 10_000): Promise<BoardOpDoc[]> {
    const list = this.opsByBoard.get(boardId);
    if (!list) return [];
    return list
      .filter((op) => op.seq > afterSeq)
      .slice(0, limit)
      .map((op) => clone(op));
  }

  async getOpIds(boardId: string): Promise<Set<string>> {
    return new Set(this.opIdsByBoard.get(boardId) ?? []);
  }

  async insertOps(ops: BoardOpDoc[]): Promise<BoardOpDoc[]> {
    const inserted: BoardOpDoc[] = [];
    for (const op of ops) {
      let idSet = this.opIdsByBoard.get(op.boardId);
      if (!idSet) {
        idSet = new Set();
        this.opIdsByBoard.set(op.boardId, idSet);
      }
      if (idSet.has(op.opId)) continue;
      idSet.add(op.opId);
      let list = this.opsByBoard.get(op.boardId);
      if (!list) {
        list = [];
        this.opsByBoard.set(op.boardId, list);
      }
      const copy = clone(op);
      list.push(copy);
      inserted.push(copy);
    }
    return inserted;
  }

  async listChatMessages(
    boardId: string,
    options?: { before?: Date; limit?: number },
  ): Promise<{ messages: ChatMessageDoc[]; hasMore: boolean }> {
    const limit = Math.max(1, Math.min(100, options?.limit ?? 50));
    const beforeMs = options?.before ? options.before.getTime() : Number.POSITIVE_INFINITY;
    const list = (this.chatByBoard.get(boardId) ?? [])
      .filter((m) => m.createdAt.getTime() < beforeMs)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const hasMore = list.length > limit;
    const page = list.slice(0, limit).reverse().map((m) => clone(m));
    return { messages: page, hasMore };
  }

  async insertChatMessage(msg: ChatMessageDoc): Promise<{ inserted: boolean; doc: ChatMessageDoc }> {
    let ids = this.chatIdsByBoard.get(msg.boardId);
    if (!ids) {
      ids = new Set();
      this.chatIdsByBoard.set(msg.boardId, ids);
    }
    let list = this.chatByBoard.get(msg.boardId);
    if (!list) {
      list = [];
      this.chatByBoard.set(msg.boardId, list);
    }
    if (ids.has(msg.messageId)) {
      const existing = list.find((m) => m.messageId === msg.messageId);
      return { inserted: false, doc: clone(existing ?? msg) };
    }
    ids.add(msg.messageId);
    const stored = clone(msg);
    list.push(stored);
    return { inserted: true, doc: clone(stored) };
  }

  async deleteChatMessage(boardId: string, messageId: string): Promise<boolean> {
    const list = this.chatByBoard.get(boardId);
    if (!list) return false;
    const idx = list.findIndex((m) => m.messageId === messageId);
    if (idx === -1) return false;
    list.splice(idx, 1);
    this.chatIdsByBoard.get(boardId)?.delete(messageId);
    return true;
  }

  async countAiUsageSince(ipHash: string, since: Date): Promise<number> {
    const sinceMs = since.getTime();
    let count = 0;
    for (const entry of this.aiLogs) {
      if (entry.ipHash === ipHash && entry.createdAt.getTime() >= sinceMs) {
        count += 1;
      }
    }
    return count;
  }

  async logAiUsage(log: AiUsageLogDoc): Promise<void> {
    this.aiLogs.push(clone(log));
  }
}
