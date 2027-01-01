import { MongoClient, type Collection, type Db } from 'mongodb';
import type {
  AiUsageLogDoc,
  BoardDoc,
  BoardOpDoc,
  BoardSnapshotDoc,
  ChatMessageDoc,
  ServerStorage,
  UserDoc,
} from './types.js';

export class MongoStorage implements ServerStorage {
  readonly mode = 'mongodb' as const;

  private readonly client: MongoClient;
  private initialized = false;
  private db!: Db;
  private users!: Collection<UserDoc>;
  private boards!: Collection<BoardDoc>;
  private snapshots!: Collection<BoardSnapshotDoc>;
  private ops!: Collection<BoardOpDoc>;
  private chat!: Collection<ChatMessageDoc>;
  private aiLogs!: Collection<AiUsageLogDoc>;

  constructor(uri: string) {
    this.client = new MongoClient(uri, {
      serverSelectionTimeoutMS: 4_000,
    });
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    await this.client.connect();
    this.db = this.client.db('syncboard');
    this.users = this.db.collection<UserDoc>('users');
    this.boards = this.db.collection<BoardDoc>('boards');
    this.snapshots = this.db.collection<BoardSnapshotDoc>('board_snapshots');
    this.ops = this.db.collection<BoardOpDoc>('board_ops');
    this.chat = this.db.collection<ChatMessageDoc>('chat_messages');
    this.aiLogs = this.db.collection<AiUsageLogDoc>('ai_usage_logs');

    await Promise.all([
      this.users.createIndex({ email: 1 }, { unique: true, sparse: true }),
      this.boards.createIndex({ slug: 1 }, { unique: true }),
      this.snapshots.createIndex({ boardId: 1, seq: -1 }),
      this.ops.createIndex({ boardId: 1, seq: 1 }),
      this.ops.createIndex({ boardId: 1, opId: 1 }, { unique: true }),
      this.chat.createIndex({ boardId: 1, createdAt: -1 }),
      this.chat.createIndex({ boardId: 1, messageId: 1 }, { unique: true }),
      this.aiLogs.createIndex({ ipHash: 1, createdAt: -1 }),
    ]);
    this.initialized = true;
  }

  async close(): Promise<void> {
    await this.client.close();
  }

  async ping(): Promise<{ ok: boolean; mode: 'mongodb'; pingMs: number }> {
    const start = performance.now();
    await this.db.command({ ping: 1 });
    return {
      ok: true,
      mode: 'mongodb',
      pingMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }

  async findUserByEmail(email: string): Promise<UserDoc | null> {
    return this.users.findOne({ email: email.trim().toLowerCase() });
  }

  async findUserById(id: string): Promise<UserDoc | null> {
    return this.users.findOne({ _id: id });
  }

  async createUser(user: UserDoc): Promise<UserDoc> {
    const doc: UserDoc = user.email
      ? { ...user, email: user.email.trim().toLowerCase() }
      : user;
    await this.users.insertOne(doc);
    return doc;
  }

  async listBoardsForUser(userId: string | null): Promise<BoardDoc[]> {
    const orClauses: Record<string, unknown>[] = [
      { isPublicDemo: true },
      { visibility: 'PUBLIC_EDIT' },
      { visibility: 'PUBLIC_VIEW' },
    ];
    if (userId) {
      orClauses.push({ ownerId: userId }, { 'members.userId': userId });
    }
    return this.boards
      .find({ $or: orClauses })
      .sort({ updatedAt: -1 })
      .limit(100)
      .toArray();
  }

  async findBoardBySlug(slug: string): Promise<BoardDoc | null> {
    return this.boards.findOne({ slug: slug.trim().toUpperCase() });
  }

  async createBoard(board: BoardDoc): Promise<BoardDoc> {
    const doc: BoardDoc = { ...board, slug: board.slug.trim().toUpperCase() };
    await this.boards.insertOne(doc);
    return doc;
  }

  async updateBoard(
    slug: string,
    patch: Partial<Omit<BoardDoc, '_id' | 'slug' | 'createdAt'>>,
  ): Promise<BoardDoc | null> {
    const res = await this.boards.findOneAndUpdate(
      { slug: slug.trim().toUpperCase() },
      { $set: { ...patch, updatedAt: patch.updatedAt ?? new Date() } },
      { returnDocument: 'after' },
    );
    return res ?? null;
  }

  async deleteBoard(slug: string): Promise<boolean> {
    const board = await this.findBoardBySlug(slug);
    if (!board) return false;
    await Promise.all([
      this.boards.deleteOne({ _id: board._id }),
      this.snapshots.deleteMany({ boardId: board._id }),
      this.ops.deleteMany({ boardId: board._id }),
      this.chat.deleteMany({ boardId: board._id }),
    ]);
    return true;
  }

  async getLatestSnapshot(boardId: string): Promise<BoardSnapshotDoc | null> {
    return this.snapshots.findOne({ boardId }, { sort: { seq: -1 } });
  }

  async insertSnapshot(snapshot: BoardSnapshotDoc): Promise<void> {
    await this.snapshots.insertOne(snapshot);
  }

  async getOpsAfterSeq(boardId: string, afterSeq: number, limit = 10_000): Promise<BoardOpDoc[]> {
    return this.ops
      .find({ boardId, seq: { $gt: afterSeq } })
      .sort({ seq: 1 })
      .limit(limit)
      .toArray();
  }

  async getOpIds(boardId: string): Promise<Set<string>> {
    const docs = await this.ops.find({ boardId }, { projection: { opId: 1 } }).toArray();
    return new Set(docs.map((d) => d.opId));
  }

  async insertOps(ops: BoardOpDoc[]): Promise<BoardOpDoc[]> {
    if (ops.length === 0) return [];
    const inserted: BoardOpDoc[] = [];
    for (const op of ops) {
      try {
        await this.ops.insertOne(op);
        inserted.push(op);
      } catch (err) {
        if ((err as { code?: number }).code === 11000) continue;
        throw err;
      }
    }
    return inserted;
  }

  async listChatMessages(
    boardId: string,
    options?: { before?: Date; limit?: number },
  ): Promise<{ messages: ChatMessageDoc[]; hasMore: boolean }> {
    const limit = Math.max(1, Math.min(100, options?.limit ?? 50));
    const filter: Record<string, unknown> = { boardId };
    if (options?.before) {
      filter['createdAt'] = { $lt: options.before };
    }
    const docs = await this.chat
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .toArray();
    const hasMore = docs.length > limit;
    const page = docs.slice(0, limit).reverse();
    return { messages: page, hasMore };
  }

  async insertChatMessage(msg: ChatMessageDoc): Promise<{ inserted: boolean; doc: ChatMessageDoc }> {
    try {
      await this.chat.insertOne(msg);
      return { inserted: true, doc: msg };
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        const existing = await this.chat.findOne({ boardId: msg.boardId, messageId: msg.messageId });
        return { inserted: false, doc: existing ?? msg };
      }
      throw err;
    }
  }

  async deleteChatMessage(boardId: string, messageId: string): Promise<boolean> {
    const res = await this.chat.deleteOne({ boardId, messageId });
    return res.deletedCount > 0;
  }

  async countAiUsageSince(ipHash: string, since: Date): Promise<number> {
    return this.aiLogs.countDocuments({ ipHash, createdAt: { $gte: since } });
  }

  async logAiUsage(log: AiUsageLogDoc): Promise<void> {
    await this.aiLogs.insertOne(log);
  }
}
