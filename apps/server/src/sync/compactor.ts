import { computeBoardHash, type CRDTStore } from '@syncboard/crdt';
import type { BoardDoc, ServerStorage } from '../db/types.js';

export const DEFAULT_COMPACTION_THRESHOLD = 500;
export const DEFAULT_TOMBSTONE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface CompactableRoom {
  board: BoardDoc;
  store: CRDTStore;
  latestSeq: number;
  lastCompactedSeq: number;
}

export interface CompactionOptions {
  threshold?: number;
  nowMs?: number;
  tombstoneRetentionMs?: number;
}

/**
 * Automatically writes a compacted board_snapshot every 500 ops while pruning
 * tombstones older than 7 days to bound snapshot growth.
 */
export async function compactBoardIfNeeded(
  room: CompactableRoom,
  storage: ServerStorage,
  options: CompactionOptions = {},
): Promise<{ compacted: boolean; seq: number; prunedCount: number; stateHash?: string }> {
  const threshold = options.threshold ?? DEFAULT_COMPACTION_THRESHOLD;
  if (room.latestSeq - room.lastCompactedSeq < threshold) {
    return { compacted: false, seq: room.lastCompactedSeq, prunedCount: 0 };
  }

  const nowMs = options.nowMs ?? Date.now();
  const retentionMs = options.tombstoneRetentionMs ?? DEFAULT_TOMBSTONE_RETENTION_MS;
  const cutoffMs = nowMs - retentionMs;

  const fullSnapshot = room.store.getSnapshot();
  let prunedCount = 0;
  const compactedElements = fullSnapshot.filter((el) => {
    const isExpiredTombstone = el.deleted.value && el.deleted.hlc.ts > 0 && el.deleted.hlc.ts < cutoffMs;
    if (isExpiredTombstone) {
      prunedCount += 1;
      return false;
    }
    return true;
  });

  const seq = room.latestSeq;
  const stateHash = computeBoardHash(compactedElements);

  await storage.insertSnapshot({
    _id: `snap-${room.board._id}-${seq}`,
    boardId: room.board._id,
    seq,
    stateHash,
    elements: compactedElements,
    createdAt: new Date(nowMs),
  });

  room.lastCompactedSeq = seq;
  room.board.lastCompactedSeq = seq;
  await storage.updateBoard(room.board.slug, {
    lastCompactedSeq: seq,
    latestSeq: seq,
  });

  return { compacted: true, seq, prunedCount, stateHash };
}
