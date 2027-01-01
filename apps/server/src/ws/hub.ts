import { CRDTStore, type CRDTElement, type CRDTOp } from '@syncboard/crdt';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyAccessToken, type AccessTokenPayload } from '../auth/jwt.js';
import { canEditBoard, resolveBoardRole } from '../auth/rbac.js';
import type { ServerConfig } from '../config.js';
import type { BoardDoc, BoardOpDoc, BoardRole, ChatMessageDoc, ChatViewportPin, ServerStorage } from '../db/types.js';
import { compactBoardIfNeeded } from '../sync/compactor.js';

export interface PeerPresenceState {
  peerId: string;
  userId: string;
  displayName: string;
  color: string;
  role: BoardRole;
  cursor: { x: number; y: number } | null;
  activeTool: string;
  selectedIds: string[];
}

interface ConnectedClient {
  ws: WebSocket;
  peerId: string;
  user: AccessTokenPayload;
  role: BoardRole;
  presence: PeerPresenceState;
}

export const MAX_CALL_PARTICIPANTS = 6;

export interface CallPeerState {
  peerId: string;
  userId: string;
  displayName: string;
  color: string;
  muted: boolean;
  cameraOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  isSpeaking: boolean;
  joinedAt: string;
}

export interface RoomRuntime {
  board: BoardDoc;
  store: CRDTStore;
  latestSeq: number;
  lastCompactedSeq: number;
  seenOpIds: Set<string>;
  clients: Map<string, ConnectedClient>;
  callPeers: Map<string, CallPeerState>;
  compacting: boolean;
}

const AVATAR_COLORS = ['#4438d6', '#c9324a', '#1f9d55', '#e08a00', '#8b45d6', '#0ea5e9'];

function randomGuestColor(): string {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)]!;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastJson(room: RoomRuntime, payload: unknown, excludePeerId?: string): void {
  const encoded = JSON.stringify(payload);
  for (const peer of room.clients.values()) {
    if (peer.peerId === excludePeerId) continue;
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(encoded);
    }
  }
}

function extractMentions(text: string): string[] {
  const seen = new Set<string>();
  const regex = /@([a-zA-Z0-9_.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const handle = match[1];
    if (handle) seen.add(handle);
  }
  return Array.from(seen);
}

function parseViewportPin(raw: unknown): ChatViewportPin | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const x = Number(obj['x']);
  const y = Number(obj['y']);
  const zoom = Number(obj['zoom']);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(zoom) || zoom <= 0) {
    return null;
  }
  const elementId =
    typeof obj['elementId'] === 'string' && obj['elementId'].trim()
      ? obj['elementId'].trim().slice(0, 128)
      : null;
  const label =
    typeof obj['label'] === 'string' && obj['label'].trim()
      ? obj['label'].trim().slice(0, 80)
      : 'Pinned view';
  return { elementId, label, x, y, zoom };
}

function serializeChatMessage(doc: ChatMessageDoc) {
  return {
    messageId: doc.messageId,
    boardId: doc.boardId,
    senderId: doc.senderId,
    senderName: doc.senderName,
    senderColor: doc.senderColor,
    recipient: doc.recipient,
    text: doc.text,
    mentions: doc.mentions,
    viewportPin: doc.viewportPin,
    createdAt: doc.createdAt.toISOString(),
  };
}

export class SyncWebSocketHub {
  private readonly wss = new WebSocketServer({ noServer: true });
  private readonly rooms = new Map<string, RoomRuntime>();
  private readonly storage: ServerStorage;
  private readonly config: ServerConfig;

  constructor(storage: ServerStorage, config: ServerConfig) {
    this.storage = storage;
    this.config = config;
  }

  attach(httpServer: Server): void {
    httpServer.on('upgrade', (req, socket, head) => {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      if (url.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => {
        void this.handleConnection(ws, req, url);
      });
    });
  }

  async close(): Promise<void> {
    for (const room of this.rooms.values()) {
      for (const client of room.clients.values()) {
        client.ws.close(1001, 'Server shutting down');
      }
      room.clients.clear();
    }
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }

  notifyBoardUpdated(board: BoardDoc): void {
    const slug = board.slug.toUpperCase();
    const room = this.rooms.get(slug);
    if (!room) return;
    room.board = board;

    const peers: PeerPresenceState[] = [];
    for (const client of room.clients.values()) {
      const nextRole = resolveBoardRole(board, client.user);
      if (!nextRole) {
        sendJson(client.ws, { type: 'ERROR', code: 'ACCESS_REVOKED', message: 'Board access revoked' });
        client.ws.close(4403, 'Access revoked');
        continue;
      }
      client.role = nextRole;
      client.presence.role = nextRole;
      peers.push(client.presence);
      sendJson(client.ws, {
        type: 'BOARD_META',
        board: {
          slug: board.slug,
          title: board.title,
          visibility: board.visibility,
          joinRequests: board.joinRequests,
        },
        role: nextRole,
      });
    }
    this.broadcastPeers(room);
  }

  getRoomPeerCount(slug: string): number {
    return this.rooms.get(slug.toUpperCase())?.clients.size ?? 0;
  }

  getActiveCallPeers(slug: string): CallPeerState[] {
    const room = this.rooms.get(slug.toUpperCase());
    if (!room) return [];
    return Array.from(room.callPeers.values());
  }

  canUserJoinCall(slug: string, userId: string): boolean {
    const room = this.rooms.get(slug.toUpperCase());
    if (!room) return true;
    if (room.callPeers.size < MAX_CALL_PARTICIPANTS) return true;
    for (const peer of room.callPeers.values()) {
      if (peer.userId === userId) return true;
    }
    return false;
  }

  async getRoomElements(slug: string): Promise<CRDTElement[]> {
    const room = await this.getOrLoadRoom(slug);
    if (!room) return [];
    return room.store.getElements();
  }

  async commitServerElements(
    slug: string,
    batchId: string,
    specs: ReadonlyArray<{
      id: string;
      kind: CRDTElement['kind'];
      zIndex?: string;
      props: Record<string, unknown>;
    }>,
  ): Promise<{ ops: BoardOpDoc[]; latestSeq: number } | null> {
    const room = await this.getOrLoadRoom(slug);
    if (!room || specs.length === 0) return null;

    const generatedOps: CRDTOp[] = [];
    for (const spec of specs) {
      const ops = room.store.createElement({
        id: spec.id,
        kind: spec.kind,
        zIndex: spec.zIndex,
        props: spec.props,
        batchId,
        recordUndo: false,
      });
      generatedOps.push(...ops);
    }

    const acceptedDocs: BoardOpDoc[] = [];
    for (const op of generatedOps) {
      if (room.seenOpIds.has(op.opId)) continue;
      room.seenOpIds.add(op.opId);
      room.latestSeq += 1;
      acceptedDocs.push({
        ...op,
        _id: `${room.board._id}:${op.opId}`,
        boardId: room.board._id,
        seq: room.latestSeq,
        createdAt: new Date(),
      });
    }

    if (acceptedDocs.length > 0) {
      await this.storage.insertOps(acceptedDocs);
      room.board.latestSeq = room.latestSeq;
      await this.storage.updateBoard(room.board.slug, { latestSeq: room.latestSeq });

      for (const peer of room.clients.values()) {
        sendJson(peer.ws, {
          type: 'OP_BATCH',
          senderId: 'server-ai',
          ops: acceptedDocs,
          latestSeq: room.latestSeq,
        });
      }

      if (!room.compacting) {
        room.compacting = true;
        void compactBoardIfNeeded(room, this.storage).finally(() => {
          room.compacting = false;
        });
      }
    }

    return { ops: acceptedDocs, latestSeq: room.latestSeq };
  }

  private async getOrLoadRoom(slug: string): Promise<RoomRuntime | null> {
    const key = slug.toUpperCase();
    const existing = this.rooms.get(key);
    if (existing) return existing;

    const board = await this.storage.findBoardBySlug(key);
    if (!board) return null;

    const store = new CRDTStore(`srv-${key}`);
    const latestSnapshot = await this.storage.getLatestSnapshot(board._id);
    let lastCompactedSeq = 0;

    if (latestSnapshot) {
      store.loadSnapshot(latestSnapshot.elements, { clearHistory: true });
      lastCompactedSeq = latestSnapshot.seq;
    }

    const trailingOps = await this.storage.getOpsAfterSeq(board._id, lastCompactedSeq, 10_000);
    if (trailingOps.length > 0) {
      store.applyBatch(trailingOps);
    }

    const seenOpIds = await this.storage.getOpIds(board._id);
    const maxOpSeq =
      trailingOps.length > 0 ? trailingOps[trailingOps.length - 1]!.seq : lastCompactedSeq;
    const latestSeq = Math.max(board.latestSeq, maxOpSeq, lastCompactedSeq);

    const runtime: RoomRuntime = {
      board,
      store,
      latestSeq,
      lastCompactedSeq,
      seenOpIds,
      clients: new Map(),
      callPeers: new Map(),
      compacting: false,
    };
    this.rooms.set(key, runtime);
    return runtime;
  }

  private broadcastPeers(room: RoomRuntime): void {
    for (const [id, c] of room.clients) {
      if (c.ws.readyState !== WebSocket.OPEN && c.ws.readyState !== WebSocket.CONNECTING) {
        room.clients.delete(id);
      }
    }
    const peers = Array.from(room.clients.values()).map((c) => c.presence);
    for (const c of room.clients.values()) {
      sendJson(c.ws, { type: 'PEERS_UPDATE', peers });
    }
  }

  private async handleConnection(
    ws: WebSocket,
    _req: IncomingMessage,
    url: URL,
  ): Promise<void> {
    const slug = (url.searchParams.get('boardId') ?? '').trim().toUpperCase();
    const token = url.searchParams.get('token') ?? '';

    if (!slug) {
      sendJson(ws, { type: 'ERROR', code: 'MISSING_BOARD', message: 'Missing boardId query parameter' });
      ws.close(4400, 'Missing boardId');
      return;
    }

    const verifiedUser = token ? await verifyAccessToken(token, this.config) : null;
    const user: AccessTokenPayload = verifiedUser ?? {
      sub: `anon-${Math.random().toString(36).slice(2, 9)}`,
      name: 'Guest',
      email: null,
      color: randomGuestColor(),
      isGuest: true,
    };

    const room = await this.getOrLoadRoom(slug);
    if (!room) {
      sendJson(ws, { type: 'ERROR', code: 'NOT_FOUND', message: 'Board not found' });
      ws.close(4404, 'Board not found');
      return;
    }

    const role = resolveBoardRole(room.board, user);
    if (!role) {
      sendJson(ws, { type: 'ERROR', code: 'FORBIDDEN', message: 'Board is private' });
      ws.close(4403, 'Forbidden');
      return;
    }

    const peerId = `p-${Math.random().toString(36).slice(2, 10)}`;
    const presence: PeerPresenceState = {
      peerId,
      userId: user.sub,
      displayName: user.name,
      color: user.color,
      role,
      cursor: null,
      activeTool: 'select',
      selectedIds: [],
    };
    const client: ConnectedClient = { ws, peerId, user, role, presence };
    room.clients.set(peerId, client);

    ws.on('message', (raw) => {
      void this.handleMessage(room, client, raw.toString());
    });

    ws.on('close', () => {
      room.clients.delete(peerId);
      if (room.callPeers.delete(peerId)) {
        const callPeers = Array.from(room.callPeers.values());
        for (const peer of room.clients.values()) {
          sendJson(peer.ws, {
            type: 'RTC_EVENT',
            event: 'CALL_LEFT',
            peerId,
            userId: client.user.sub,
            callPeers,
          });
        }
      }
      this.broadcastPeers(room);
    });

    ws.on('error', () => {
      room.clients.delete(peerId);
      if (room.callPeers.delete(peerId)) {
        const callPeers = Array.from(room.callPeers.values());
        for (const peer of room.clients.values()) {
          sendJson(peer.ws, {
            type: 'RTC_EVENT',
            event: 'CALL_LEFT',
            peerId,
            userId: client.user.sub,
            callPeers,
          });
        }
      }
    });
  }

  private async handleMessage(
    room: RoomRuntime,
    client: ConnectedClient,
    raw: string,
  ): Promise<void> {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      sendJson(client.ws, { type: 'ERROR', code: 'INVALID_JSON', message: 'Malformed JSON payload' });
      return;
    }

    const type = msg['type'];

    if (type === 'SYNC_HELLO') {
      const lastSeq = Number(msg['lastSeq'] ?? 0);
      const canCatchUpIncrementally =
        Number.isFinite(lastSeq) && lastSeq > 0 && lastSeq >= room.lastCompactedSeq && lastSeq <= room.latestSeq;

      let snapshot: CRDTElement[] | null = null;
      let ops: CRDTOp[] = [];

      if (canCatchUpIncrementally) {
        const deltaDocs = await this.storage.getOpsAfterSeq(room.board._id, lastSeq, 10_000);
        ops = deltaDocs;
      } else {
        snapshot = room.store.getSnapshot();
        ops = [];
      }

      const peers = Array.from(room.clients.values()).map((c) => c.presence);
      sendJson(client.ws, {
        type: 'SYNC_WELCOME',
        peerId: client.peerId,
        board: {
          slug: room.board.slug,
          title: room.board.title,
          visibility: room.board.visibility,
          ownerId: room.board.ownerId,
          joinRequests: room.board.joinRequests,
        },
        role: client.role,
        latestSeq: room.latestSeq,
        snapshot,
        ops,
        peers,
        callPeers: Array.from(room.callPeers.values()),
      });
      this.broadcastPeers(room);
      return;
    }

    if (type === 'OP_BATCH') {
      if (!canEditBoard(client.role)) {
        sendJson(client.ws, {
          type: 'ERROR',
          code: 'FORBIDDEN_VIEWER',
          message: 'Board is view-only — edits are rejected.',
        });
        return;
      }

      const incoming = msg['ops'];
      if (!Array.isArray(incoming) || incoming.length === 0) return;

      const acceptedDocs: BoardOpDoc[] = [];
      const ackIds: string[] = [];

      for (const item of incoming) {
        const op = item as CRDTOp;
        if (!op || typeof op.opId !== 'string' || typeof op.elementId !== 'string' || !op.hlc) {
          continue;
        }
        ackIds.push(op.opId);
        if (room.seenOpIds.has(op.opId)) {
          continue;
        }
        room.seenOpIds.add(op.opId);
        room.latestSeq += 1;
        acceptedDocs.push({
          ...op,
          _id: `${room.board._id}:${op.opId}`,
          boardId: room.board._id,
          seq: room.latestSeq,
          createdAt: new Date(),
        });
      }

      if (acceptedDocs.length > 0) {
        room.store.applyBatch(acceptedDocs);
        await this.storage.insertOps(acceptedDocs);
        room.board.latestSeq = room.latestSeq;
        await this.storage.updateBoard(room.board.slug, { latestSeq: room.latestSeq });

        broadcastJson(
          room,
          {
            type: 'OP_BATCH',
            senderId: client.peerId,
            ops: acceptedDocs,
            latestSeq: room.latestSeq,
          },
          client.peerId,
        );

        if (!room.compacting) {
          room.compacting = true;
          void compactBoardIfNeeded(room, this.storage).finally(() => {
            room.compacting = false;
          });
        }
      }

      sendJson(client.ws, {
        type: 'OP_ACK',
        opIds: ackIds,
        latestSeq: room.latestSeq,
      });
      return;
    }

    if (type === 'PRESENCE') {
      const cursor = msg['cursor'];
      client.presence.cursor =
        cursor && typeof (cursor as { x?: unknown }).x === 'number' && typeof (cursor as { y?: unknown }).y === 'number'
          ? { x: (cursor as { x: number }).x, y: (cursor as { y: number }).y }
          : null;
      if (typeof msg['activeTool'] === 'string') {
        client.presence.activeTool = msg['activeTool'];
      }
      if (Array.isArray(msg['selectedIds'])) {
        client.presence.selectedIds = msg['selectedIds'].filter((x): x is string => typeof x === 'string');
      }

      broadcastJson(room, { type: 'PRESENCE', peer: client.presence }, client.peerId);
      return;
    }

    if (type === 'CHAT_MSG') {
      const rawId = typeof msg['messageId'] === 'string' ? msg['messageId'].trim() : '';
      const rawText = typeof msg['text'] === 'string' ? msg['text'].trim() : '';
      if (!rawId || rawId.length > 128) {
        sendJson(client.ws, {
          type: 'ERROR',
          code: 'INVALID_CHAT',
          message: 'Chat messageId must be a non-empty string.',
        });
        return;
      }
      if (!rawText || rawText.length > 2000) {
        sendJson(client.ws, {
          type: 'ERROR',
          code: 'INVALID_CHAT',
          message: 'Chat message text must be between 1 and 2000 characters.',
        });
        return;
      }

      const recipient =
        typeof msg['recipient'] === 'string' && msg['recipient'].trim()
          ? msg['recipient'].trim().slice(0, 64)
          : 'Everyone';
      const viewportPin = parseViewportPin(msg['viewportPin']);
      const mentions = extractMentions(rawText);
      const doc: ChatMessageDoc = {
        _id: `${room.board._id}:${rawId}`,
        boardId: room.board._id,
        messageId: rawId,
        senderId: client.user.sub,
        senderName:
          typeof msg['senderName'] === 'string' && msg['senderName'].trim()
            ? msg['senderName'].trim().slice(0, 48)
            : client.user.name,
        senderColor: client.user.color,
        recipient,
        text: rawText,
        mentions,
        viewportPin,
        createdAt: new Date(),
      };

      const result = await this.storage.insertChatMessage(doc);
      sendJson(client.ws, {
        type: 'CHAT_ACK',
        messageId: rawId,
        createdAt: result.doc.createdAt.toISOString(),
      });

      if (result.inserted) {
        const serialized = serializeChatMessage(result.doc);
        for (const peer of room.clients.values()) {
          sendJson(peer.ws, { type: 'CHAT_MSG', message: serialized });
        }
      }
      return;
    }

    if (type === 'CHAT_DELETE') {
      const rawId = typeof msg['messageId'] === 'string' ? msg['messageId'].trim() : '';
      if (!rawId) return;
      const deleted = await this.storage.deleteChatMessage(room.board._id, rawId);
      if (deleted) {
        for (const peer of room.clients.values()) {
          sendJson(peer.ws, { type: 'CHAT_DELETE', messageId: rawId });
        }
      }
      return;
    }

    if (type === 'RTC_EVENT') {
      const event = typeof msg['event'] === 'string' ? msg['event'] : '';
      const allowed = new Set([
        'CALL_JOINED',
        'CALL_LEFT',
        'TRACK_PUBLISHED',
        'TRACK_UNPUBLISHED',
        'SCREEN_SHARE_STARTED',
        'SCREEN_SHARE_STOPPED',
        'ACTIVE_SPEAKER',
        'HAND_RAISED',
      ]);
      if (!allowed.has(event)) {
        sendJson(client.ws, {
          type: 'ERROR',
          code: 'INVALID_RTC_EVENT',
          message: `Unsupported RTC event: ${event}`,
        });
        return;
      }

      if (event === 'CALL_JOINED') {
        if (!room.callPeers.has(client.peerId) && room.callPeers.size >= MAX_CALL_PARTICIPANTS) {
          sendJson(client.ws, {
            type: 'ERROR',
            code: 'CALL_FULL',
            message: 'Video call is full (max 6 participants).',
          });
          return;
        }
        const displayName =
          typeof msg['displayName'] === 'string' && msg['displayName'].trim()
            ? msg['displayName'].trim().slice(0, 48)
            : client.user.name;
        const existing = room.callPeers.get(client.peerId);
        room.callPeers.set(client.peerId, {
          peerId: client.peerId,
          userId: client.user.sub,
          displayName,
          color: client.user.color,
          muted: Boolean(msg['muted']),
          cameraOff: Boolean(msg['cameraOff']),
          screenSharing: existing?.screenSharing ?? false,
          handRaised: existing?.handRaised ?? false,
          isSpeaking: existing?.isSpeaking ?? false,
          joinedAt: existing?.joinedAt ?? new Date().toISOString(),
        });
      } else if (event === 'CALL_LEFT') {
        room.callPeers.delete(client.peerId);
      } else {
        const entry = room.callPeers.get(client.peerId);
        if (entry) {
          if (event === 'TRACK_PUBLISHED' || event === 'TRACK_UNPUBLISHED') {
            const track = typeof msg['track'] === 'string' ? msg['track'] : '';
            const published = event === 'TRACK_PUBLISHED';
            if (track === 'audio') entry.muted = !published;
            else if (track === 'video') entry.cameraOff = !published;
            else if (track === 'screen') entry.screenSharing = published;
          } else if (event === 'SCREEN_SHARE_STARTED') {
            entry.screenSharing = true;
          } else if (event === 'SCREEN_SHARE_STOPPED') {
            entry.screenSharing = false;
          } else if (event === 'ACTIVE_SPEAKER') {
            entry.isSpeaking = Boolean(msg['speaking']);
          } else if (event === 'HAND_RAISED') {
            entry.handRaised = Boolean(msg['raised']);
          }
        }
      }

      const callPeers = Array.from(room.callPeers.values());
      for (const peer of room.clients.values()) {
        sendJson(peer.ws, {
          type: 'RTC_EVENT',
          event,
          peerId: client.peerId,
          userId: client.user.sub,
          payload: msg,
          callPeers,
        });
      }
    }
  }
}
