import type { RoomChatMessage, ViewportPin } from '../ports/appPorts';
import type { BoardSyncPort } from '../ports/boardSyncPort';
import type { RoomChatPort, RoomChatSnapshot } from '../ports/chatPort';
import { resolveApiUrl } from '../config/endpoints';
import { getDefaultPersistenceStore, type LocalPersistenceStore } from './indexedDbStore';

export interface WsIndexedDbChatAdapterOptions {
  roomCode: string;
  syncPort: BoardSyncPort;
  getToken: () => string | null;
  persistence?: LocalPersistenceStore;
  fetchFn?: typeof fetch;
}

interface RawServerChatMessage {
  messageId: string;
  senderId?: string;
  senderName: string;
  senderColor?: string;
  recipient?: string;
  text: string;
  mentions?: string[];
  viewportPin?: ViewportPin | null;
  createdAt: string | number;
}

function extractMentionsLocal(text: string): string[] {
  const seen = new Set<string>();
  const regex = /@([a-zA-Z0-9_.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match[1]) seen.add(match[1]);
  }
  return Array.from(seen);
}

function fromServerMessage(raw: RawServerChatMessage): RoomChatMessage {
  const createdMs =
    typeof raw.createdAt === 'number'
      ? raw.createdAt
      : Date.parse(raw.createdAt) || Date.now();
  return {
    id: raw.messageId,
    senderId: raw.senderId,
    sender: raw.senderName,
    senderColor: raw.senderColor,
    recipient: raw.recipient ?? 'Everyone',
    text: raw.text,
    mentions: raw.mentions ?? extractMentionsLocal(raw.text),
    delivery: 'synced',
    createdAt: createdMs,
    pin: raw.viewportPin ?? null,
  };
}

function createMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 9);
  return `chat-${Date.now().toString(36)}-${rand}`;
}

/**
 * Local-first chat adapter multiplexed over BoardSyncPort's WebSocket packet
 * channel with IndexedDB chat_cache + chat_outbox durability and REST cursor
 * pagination.
 */
export class WsIndexedDbChatAdapter implements RoomChatPort {
  private readonly roomCode: string;
  private readonly syncPort: BoardSyncPort;
  private readonly getToken: () => string | null;
  private readonly persistence: LocalPersistenceStore;
  private readonly fetchFn: typeof fetch;

  private readonly messagesById = new Map<string, RoomChatMessage>();
  private readonly listeners = new Set<(snap: RoomChatSnapshot) => void>();

  private hasMore = false;
  private nextCursor: string | null = null;
  private loading = false;
  private started = false;
  private unsubPackets: (() => void) | null = null;
  private unsubStatus: (() => void) | null = null;

  private snapshot: RoomChatSnapshot = {
    messages: [],
    hasMore: false,
    loading: false,
    pendingCount: 0,
  };

  constructor(options: WsIndexedDbChatAdapterOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.syncPort = options.syncPort;
    this.getToken = options.getToken;
    this.persistence = options.persistence ?? getDefaultPersistenceStore();
    this.fetchFn = options.fetchFn ?? ((...args) => fetch(...args));
  }

  start(): void {
    if (this.started) return;
    this.started = true;

    this.unsubPackets =
      this.syncPort.subscribePackets?.((msg) => {
        this.handlePacket(msg);
      }) ?? null;

    this.unsubStatus = this.syncPort.subscribeStatus((status) => {
      if (status.state === 'synced') {
        this.flushOutbox();
        if (this.messagesById.size === 0 && !this.loading) {
          void this.fetchLatestHistory();
        }
      }
    });

    void this.hydrateAndFetch();
  }

  stop(): void {
    this.started = false;
    this.unsubPackets?.();
    this.unsubPackets = null;
    this.unsubStatus?.();
    this.unsubStatus = null;
  }

  getSnapshot(): RoomChatSnapshot {
    return this.snapshot;
  }

  subscribe(listener: (snap: RoomChatSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  sendMessage(input: {
    senderName: string;
    recipient: string;
    text: string;
    pin?: ViewportPin | null;
  }): RoomChatMessage {
    const trimmed = input.text.trim();
    const message: RoomChatMessage = {
      id: createMessageId(),
      sender: input.senderName,
      recipient: input.recipient || 'Everyone',
      text: trimmed,
      mentions: extractMentionsLocal(trimmed),
      delivery: 'pending',
      createdAt: Date.now(),
      pin: input.pin ?? null,
    };

    this.messagesById.set(message.id, message);
    this.emit();

    void this.persistence.enqueueChatOutbox(this.roomCode, message);
    this.sendOverSocket(message);
    return message;
  }

  deleteMessage(messageId: string): void {
    this.messagesById.delete(messageId);
    this.emit();
    void this.persistence.removeChatMessage(this.roomCode, messageId);
    this.syncPort.sendPacket?.({
      type: 'CHAT_DELETE',
      messageId,
    });
  }

  async loadOlderHistory(): Promise<void> {
    if (this.loading || !this.hasMore || !this.nextCursor) return;
    await this.fetchHistoryPage(this.nextCursor);
  }

  private async hydrateAndFetch(): Promise<void> {
    this.loading = true;
    this.emit();

    try {
      const local = await this.persistence.loadLocalChat(this.roomCode);
      for (const msg of local.cached) {
        this.messagesById.set(msg.id, { ...msg, delivery: 'synced' });
      }
      for (const pending of local.outbox) {
        const existing = this.messagesById.get(pending.id);
        if (!existing || existing.delivery !== 'synced') {
          this.messagesById.set(pending.id, { ...pending, delivery: 'pending' });
        }
      }
      this.emit();
    } catch {
      // Ignore IDB errors and continue with network fetch.
    }

    await this.fetchLatestHistory();
    this.loading = false;
    this.emit();

    if (this.syncPort.getStatus().state === 'synced') {
      this.flushOutbox();
    }
  }

  private async fetchLatestHistory(): Promise<void> {
    await this.fetchHistoryPage(null);
  }

  private async fetchHistoryPage(beforeCursor: string | null): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    const wasLoading = this.loading;
    if (!wasLoading) {
      this.loading = true;
      this.emit();
    }

    try {
      const token = this.getToken();
      const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
      const params = new URLSearchParams({ limit: '50' });
      if (beforeCursor) params.set('before', beforeCursor);

      const res = await this.fetchFn(
        resolveApiUrl(`/boards/${encodeURIComponent(this.roomCode)}/chat?${params.toString()}`),
        { headers, credentials: 'include' },
      );

      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const data = (await res.json()) as {
          messages?: RawServerChatMessage[];
          hasMore?: boolean;
          nextCursor?: string | null;
        };
        const incoming = Array.isArray(data.messages) ? data.messages : [];
        const syncedBatch: RoomChatMessage[] = [];
        for (const raw of incoming) {
          const msg = fromServerMessage(raw);
          this.messagesById.set(msg.id, msg);
          syncedBatch.push(msg);
          void this.persistence.ackChatOutbox(this.roomCode, msg.id, msg.createdAt);
        }
        if (syncedBatch.length > 0) {
          void this.persistence.saveChatMessages(this.roomCode, syncedBatch);
        }
        this.hasMore = Boolean(data.hasMore);
        this.nextCursor = data.nextCursor ?? null;
      }
    } catch {
      // Offline or blocked network: keep local cache + outbox intact.
    } finally {
      if (!wasLoading) {
        this.loading = false;
      }
      this.emit();
    }
  }

  private handlePacket(msg: Record<string, unknown>): void {
    const type = msg['type'];

    if (type === 'SYNC_WELCOME') {
      this.flushOutbox();
      return;
    }

    if (type === 'CHAT_ACK') {
      const messageId = typeof msg['messageId'] === 'string' ? msg['messageId'] : '';
      if (!messageId) return;
      const createdRaw = msg['createdAt'];
      const createdAt =
        typeof createdRaw === 'string' || typeof createdRaw === 'number'
          ? Date.parse(String(createdRaw)) || Date.now()
          : undefined;
      const existing = this.messagesById.get(messageId);
      if (existing) {
        const next: RoomChatMessage = {
          ...existing,
          delivery: 'synced',
          createdAt: createdAt ?? existing.createdAt,
        };
        this.messagesById.set(messageId, next);
        void this.persistence.saveChatMessages(this.roomCode, [next]);
      }
      void this.persistence.ackChatOutbox(this.roomCode, messageId, createdAt);
      this.emit();
      return;
    }

    if (type === 'CHAT_MSG') {
      const raw = msg['message'] as RawServerChatMessage | undefined;
      if (!raw || typeof raw.messageId !== 'string') return;
      const next = fromServerMessage(raw);
      this.messagesById.set(next.id, next);
      void this.persistence.ackChatOutbox(this.roomCode, next.id, next.createdAt);
      void this.persistence.saveChatMessages(this.roomCode, [next]);
      this.emit();
      return;
    }

    if (type === 'CHAT_DELETE') {
      const messageId = typeof msg['messageId'] === 'string' ? msg['messageId'] : '';
      if (!messageId) return;
      this.messagesById.delete(messageId);
      void this.persistence.removeChatMessage(this.roomCode, messageId);
      this.emit();
    }
  }

  private sendOverSocket(message: RoomChatMessage): boolean {
    if (!this.syncPort.sendPacket) return false;
    return this.syncPort.sendPacket({
      type: 'CHAT_MSG',
      messageId: message.id,
      senderName: message.sender,
      recipient: message.recipient,
      text: message.text,
      viewportPin: message.pin ?? null,
    });
  }

  private flushOutbox(): void {
    const pending = Array.from(this.messagesById.values())
      .filter((m) => m.delivery === 'pending')
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const msg of pending) {
      this.sendOverSocket(msg);
    }
  }

  private emit(): void {
    const messages = Array.from(this.messagesById.values()).sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
    const pendingCount = messages.filter((m) => m.delivery === 'pending').length;
    this.snapshot = {
      messages,
      hasMore: this.hasMore,
      loading: this.loading,
      pendingCount,
    };
    for (const listener of this.listeners) {
      listener(this.snapshot);
    }
  }
}
