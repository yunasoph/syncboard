import type { RoomChatMessage, ViewportPin } from './appPorts';

export interface RoomChatSnapshot {
  messages: RoomChatMessage[];
  hasMore: boolean;
  loading: boolean;
  pendingCount: number;
}

/**
 * Transport-agnostic room chat port.
 * Decouples RoomSidePanel / RoomWorkspace from WebSocket multiplexing,
 * REST pagination, and IndexedDB outbox persistence.
 */
export interface RoomChatPort {
  start(): void;
  stop(): void;
  getSnapshot(): RoomChatSnapshot;
  subscribe(listener: (snap: RoomChatSnapshot) => void): () => void;
  sendMessage(input: {
    senderName: string;
    recipient: string;
    text: string;
    pin?: ViewportPin | null;
  }): RoomChatMessage;
  deleteMessage(messageId: string): void;
  loadOlderHistory(): Promise<void>;
}
