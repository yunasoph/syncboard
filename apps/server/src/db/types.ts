import type { CRDTElement, CRDTOp } from '@syncboard/crdt';

export type BoardVisibility = 'PUBLIC_EDIT' | 'PUBLIC_VIEW' | 'PRIVATE';
export type BoardRole = 'OWNER' | 'EDITOR' | 'VIEWER';
export type BoardStarter = 'rate-limiter' | 'brainstorm' | 'sprint' | 'blank';

export interface UserDoc {
  _id: string;
  email: string | null;
  passwordHash: string | null;
  oauthProvider: 'github' | 'google' | null;
  displayName: string;
  avatarColor: string;
  createdAt: Date;
}

export interface BoardMember {
  userId: string;
  displayName: string;
  role: BoardRole;
}

export interface BoardJoinRequest {
  userId: string;
  displayName: string;
  requestedAt: Date;
}

export interface BoardDoc {
  _id: string;
  slug: string;
  title: string;
  ownerId: string;
  isPublicDemo: boolean;
  visibility: BoardVisibility;
  starter: BoardStarter;
  members: BoardMember[];
  joinRequests: BoardJoinRequest[];
  latestSeq: number;
  lastCompactedSeq: number;
  updatedAt: Date;
  createdAt: Date;
}

export interface BoardSnapshotDoc {
  _id: string;
  boardId: string;
  seq: number;
  stateHash: string;
  elements: CRDTElement[];
  createdAt: Date;
}

export interface BoardOpDoc extends CRDTOp {
  _id: string;
  boardId: string;
  seq: number;
  createdAt: Date;
}

export interface ChatViewportPin {
  elementId: string | null;
  label: string;
  x: number;
  y: number;
  zoom: number;
}

export interface ChatMessageDoc {
  _id: string;
  boardId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  recipient: string;
  text: string;
  mentions: string[];
  viewportPin: ChatViewportPin | null;
  createdAt: Date;
}

export interface AiUsageLogDoc {
  _id: string;
  ipHash: string;
  userId: string | null;
  promptTokens: number;
  completionTokens: number;
  layoutMs: number;
  createdAt: Date;
}

export interface ServerStorage {
  readonly mode: 'mongodb' | 'memory';
  init(): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<{ ok: boolean; mode: 'mongodb' | 'memory'; pingMs: number }>;

  // users
  findUserByEmail(email: string): Promise<UserDoc | null>;
  findUserById(id: string): Promise<UserDoc | null>;
  createUser(user: UserDoc): Promise<UserDoc>;

  // boards
  listBoardsForUser(userId: string | null): Promise<BoardDoc[]>;
  findBoardBySlug(slug: string): Promise<BoardDoc | null>;
  createBoard(board: BoardDoc): Promise<BoardDoc>;
  updateBoard(slug: string, patch: Partial<Omit<BoardDoc, '_id' | 'slug' | 'createdAt'>>): Promise<BoardDoc | null>;
  deleteBoard(slug: string): Promise<boolean>;

  // snapshots & ops
  getLatestSnapshot(boardId: string): Promise<BoardSnapshotDoc | null>;
  insertSnapshot(snapshot: BoardSnapshotDoc): Promise<void>;
  getOpsAfterSeq(boardId: string, afterSeq: number, limit?: number): Promise<BoardOpDoc[]>;
  getOpIds(boardId: string): Promise<Set<string>>;
  insertOps(ops: BoardOpDoc[]): Promise<BoardOpDoc[]>;

  // chat & ai usage logs
  listChatMessages(
    boardId: string,
    options?: { before?: Date; limit?: number },
  ): Promise<{ messages: ChatMessageDoc[]; hasMore: boolean }>;
  insertChatMessage(msg: ChatMessageDoc): Promise<{ inserted: boolean; doc: ChatMessageDoc }>;
  deleteChatMessage(boardId: string, messageId: string): Promise<boolean>;
  countAiUsageSince(ipHash: string, since: Date): Promise<number>;
  logAiUsage(log: AiUsageLogDoc): Promise<void>;
}
